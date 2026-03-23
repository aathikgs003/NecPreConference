jest.mock('../config/db', () => ({
  db: {
    query: jest.fn(),
  },
}));

jest.mock('../model/User', () => ({
  findAll: jest.fn(),
}));

const { db } = require('../config/db');
const {
  assignParticipantIdToUser,
  buildPid,
  parsePidSequence,
} = require('../service/participantIdService');

describe('participantIdService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('buildPid expands beyond six digits after PID999999', () => {
    expect(buildPid(999999n)).toBe('PID999999');
    expect(buildPid(1000000n)).toBe('PID1000000');
  });

  test('parsePidSequence reads long PID values safely', () => {
    expect(parsePidSequence('PID000115')).toBe(115n);
    expect(parsePidSequence('PID1000000')).toBe(1000000n);
  });

  test('assignParticipantIdToUser rolls over correctly after PID999999', async () => {
    db.query.mockImplementation((sql, params, callback) => {
      if (sql.includes("GET_LOCK")) return callback(null, [{ l: 1 }]);
      if (sql.includes("WHERE participantId REGEXP")) {
        return callback(null, [{ participantId: 'PID999999' }]);
      }
      if (sql.includes("RELEASE_LOCK")) return callback(null, []);
      return callback(new Error(`Unexpected SQL: ${sql}`));
    });

    const user = {
      isAdmin: false,
      role: 'student',
      participantId: null,
      update: jest.fn().mockResolvedValue(true),
    };

    const pid = await assignParticipantIdToUser(user);

    expect(pid).toBe('PID1000000');
    expect(user.update).toHaveBeenCalledWith({ participantId: 'PID1000000' });
  });

  test('buildPid throws when sequence exceeds database column capacity', () => {
    expect(() => buildPid(BigInt(`1${'0'.repeat(29)}`))).toThrow(
      'Participant ID sequence limit reached'
    );
  });
});
