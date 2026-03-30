require('dotenv').config();
const User = require('../model/User');
const bcrypt = require('bcryptjs');
const { connectDB } = require('../config/db');
const { getConfiguredAdminAccounts, normalizeAdminEmail } = require('../service/adminAccountService');

function parseCliArgs(argv = process.argv.slice(2)) {
  const args = {};

  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index];
    if (!current.startsWith('--')) continue;

    const key = current.slice(2);
    const next = argv[index + 1];

    if (!next || next.startsWith('--')) {
      args[key] = 'true';
      continue;
    }

    args[key] = next;
    index += 1;
  }

  return args;
}

function getAdminAccountsToSeed() {
  const cliArgs = parseCliArgs();
  const cliEmail = normalizeAdminEmail(cliArgs.email);
  const cliPassword = String(cliArgs.password || '').trim();
  const cliName = String(cliArgs.name || '').trim() || 'Administrator';

  if ((cliEmail && !cliPassword) || (!cliEmail && cliPassword)) {
    throw new Error('Both --email and --password are required when using CLI arguments.');
  }

  if (cliEmail && cliPassword) {
    return [{ email: cliEmail, password: cliPassword, name: cliName }];
  }

  return getConfiguredAdminAccounts();
}

async function upsertAdminAccount(account) {
  const hashed = await bcrypt.hash(account.password, 12);
  const existing = await User.findOne({ where: { email: account.email } });

  if (existing) {
    await existing.update({
      name: account.name || existing.name,
      password: hashed,
      department: 'Admin',
      isAdmin: true,
      role: 'admin',
    });

    return { email: account.email, created: false };
  }

  const admin = new User({
    name: account.name || 'Administrator',
    email: account.email,
    password: hashed,
    college: 'NA',
    department: 'Admin',
    phone: '0000000000',
    year: 'NA',
    isAdmin: true,
    role: 'admin'
  },
  );
  await admin.save();

  return { email: account.email, created: true };
}

async function seed() {
  try {
    await connectDB();

    const accounts = getAdminAccountsToSeed();

    for (const account of accounts) {
      const result = await upsertAdminAccount(account);
      console.log(
        result.created ? 'Admin user created:' : 'Updated existing user to admin:',
        result.email
      );
    }

    console.log(
      'Seeded default NEC admin accounts plus any ADMIN_EMAIL_x overrides, or use --email and --password for a one-off admin.'
    );
    process.exit(0);
  } catch (err) {
    console.error('Seed Admin Error:', err);
    process.exit(1);
  }
}

seed();
