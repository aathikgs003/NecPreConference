const { Op } = require("sequelize");
const { db } = require("../config/db");
const User = require("../model/User");

const PID_PREFIX = "PID";
const PID_MIN_DIGITS = 6;
const PARTICIPANT_ID_COLUMN_LENGTH = 32;
const PARTICIPANT_ID_MAX_DIGITS = PARTICIPANT_ID_COLUMN_LENGTH - PID_PREFIX.length;

const query = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => {
      if (err) return reject(err);
      resolve(result);
    });
  });

const normalizeSequence = (seq) => {
  if (typeof seq === "bigint") {
    if (seq < 0n) throw new Error("Participant ID sequence must be positive");
    return seq;
  }

  const text = String(seq ?? "").trim();
  if (!/^\d+$/.test(text)) {
    throw new Error("Participant ID sequence must be numeric");
  }

  return BigInt(text);
};

const parsePidSequence = (participantId) => {
  const raw = String(participantId || "").trim();
  const normalized = raw.startsWith(PID_PREFIX) ? raw.slice(PID_PREFIX.length) : raw;
  return normalizeSequence(normalized || "0");
};

const buildPid = (seq) => {
  const normalized = normalizeSequence(seq);
  const digits = normalized.toString();

  if (digits.length > PARTICIPANT_ID_MAX_DIGITS) {
    throw new Error("Participant ID sequence limit reached for the current database column");
  }

  return `${PID_PREFIX}${digits.padStart(PID_MIN_DIGITS, "0")}`;
};

const ensureParticipantIdColumn = async () => {
  try {
    await query("ALTER TABLE users ADD COLUMN participantId VARCHAR(32) NULL");
  } catch (err) {
    if (err.code !== "ER_DUP_FIELDNAME") throw err;
  }

  await query("ALTER TABLE users MODIFY COLUMN participantId VARCHAR(32) NULL");

  try {
    await query("CREATE UNIQUE INDEX ux_users_participantId ON users (participantId)");
  } catch (err) {
    if (err.code !== "ER_DUP_KEYNAME" && err.code !== "ER_DUP_ENTRY") throw err;
  }
};

const nextParticipantId = async () => {
  const lockRows = await query("SELECT GET_LOCK('participant_id_lock', 10) AS l");
  const locked = Array.isArray(lockRows) && Number(lockRows[0]?.l) === 1;
  if (!locked) throw new Error("Unable to acquire participant ID lock");

  try {
    const rows = await query(
      `SELECT participantId
       FROM users
       WHERE participantId REGEXP '^PID[0-9]+$'
       ORDER BY LENGTH(SUBSTRING(participantId, 4)) DESC,
                SUBSTRING(participantId, 4) DESC
       LIMIT 1`
    );
    const lastPid = rows?.[0]?.participantId || null;
    const lastSeq = lastPid ? parsePidSequence(lastPid) : 0n;
    return buildPid(lastSeq + 1n);
  } finally {
    await query("DO RELEASE_LOCK('participant_id_lock')");
  }
};

const assignParticipantIdToUser = async (user) => {
  if (!user) return null;
  if (user.isAdmin || String(user.role || "").toLowerCase() === "admin") return null;
  if (user.participantId) return user.participantId;

  for (let i = 0; i < 5; i += 1) {
    const pid = await nextParticipantId();
    try {
      await user.update({ participantId: pid });
      return pid;
    } catch (err) {
      if (err?.name === "SequelizeUniqueConstraintError" || err?.parent?.code === "ER_DUP_ENTRY") {
        continue;
      }
      throw err;
    }
  }
  throw new Error("Failed to assign unique participant ID");
};

const backfillParticipantIds = async () => {
  const users = await User.findAll({
    where: {
      [Op.and]: [
        { isAdmin: false },
        { role: { [Op.ne]: "admin" } },
        {
          [Op.or]: [{ participantId: null }, { participantId: "" }],
        },
      ],
    },
    order: [["createdAt", "ASC"]],
  });

  let updated = 0;
  for (const user of users) {
    await assignParticipantIdToUser(user);
    updated += 1;
  }
  return updated;
};

const initializeParticipantIds = async () => {
  await ensureParticipantIdColumn();
  const updated = await backfillParticipantIds();
  if (updated > 0) {
    console.log(`Participant IDs backfilled: ${updated}`);
  } else {
    console.log("Participant IDs already present for existing participants");
  }
};

module.exports = {
  initializeParticipantIds,
  assignParticipantIdToUser,
  buildPid,
  parsePidSequence,
};
