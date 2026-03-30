const DEFAULT_ADMIN_PASSWORD = 'necadmin123';

const DEFAULT_PRIMARY_ADMIN = Object.freeze({
  email: 'admin@gmail.com',
  password: DEFAULT_ADMIN_PASSWORD,
  name: 'Administrator',
});

const DEFAULT_ADMIN_ACCOUNTS = Object.freeze([
  DEFAULT_PRIMARY_ADMIN,
  { email: 'admincse@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'CSE Admin' },
  { email: 'adminece@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'ECE Admin' },
  { email: 'admineee@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'EEE Admin' },
  { email: 'adminmech@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'Mechanical Admin' },
  { email: 'adminit@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'IT Admin' },
  { email: 'adminaids@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'AI&DS Admin' },
  { email: 'admincivil@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'Civil Admin' },
  { email: 'adminsh@gmail.com', password: DEFAULT_ADMIN_PASSWORD, name: 'Science and Humanities Admin' },
]);

const normalizeAdminEmail = (value) => String(value || '').trim().toLowerCase();

const createAdminAccount = (account, fallbackName = 'Administrator') => {
  const email = normalizeAdminEmail(account?.email);
  const password = String(account?.password || '').trim();
  const name = String(account?.name || '').trim() || fallbackName;

  if (!email || !password) {
    return null;
  }

  return { email, password, name };
};

const dedupeAccounts = (accounts) => {
  const uniqueAccounts = new Map();

  for (const account of accounts) {
    if (!account) continue;
    uniqueAccounts.set(account.email, account);
  }

  return [...uniqueAccounts.values()];
};

const getNumberedAdminSuffixes = (env = process.env) => {
  const suffixes = new Set();

  for (const key of Object.keys(env)) {
    const match = key.match(/^ADMIN_(?:EMAIL|PASS|NAME)_(\d+)$/);
    if (match?.[1]) {
      suffixes.add(match[1]);
    }
  }

  return [...suffixes].sort((left, right) => Number(left) - Number(right));
};

const getConfiguredAdminAccounts = (env = process.env) => {
  const configuredAccounts = [
    ...DEFAULT_ADMIN_ACCOUNTS.map((account) =>
      createAdminAccount(account, account.name || DEFAULT_PRIMARY_ADMIN.name)
    ),
    createAdminAccount(
      {
        email: env.ADMIN_EMAIL || DEFAULT_PRIMARY_ADMIN.email,
        password: env.ADMIN_PASS || DEFAULT_PRIMARY_ADMIN.password,
        name: env.ADMIN_NAME || DEFAULT_PRIMARY_ADMIN.name,
      },
      DEFAULT_PRIMARY_ADMIN.name
    ),
    createAdminAccount(
      {
        email: env.SECOND_ADMIN_EMAIL || env.ADMIN_SECONDARY_EMAIL,
        password: env.SECOND_ADMIN_PASS || env.ADMIN_SECONDARY_PASS,
        name: env.SECOND_ADMIN_NAME || env.ADMIN_SECONDARY_NAME || 'Administrator 2',
      },
      'Administrator 2'
    ),
  ];

  for (const suffix of getNumberedAdminSuffixes(env)) {
    configuredAccounts.push(
      createAdminAccount(
        {
          email: env[`ADMIN_EMAIL_${suffix}`],
          password: env[`ADMIN_PASS_${suffix}`],
          name: env[`ADMIN_NAME_${suffix}`] || `Administrator ${suffix}`,
        },
        `Administrator ${suffix}`
      )
    );
  }

  return dedupeAccounts(configuredAccounts.filter(Boolean));
};

const findConfiguredAdminAccount = (email, password, env = process.env) => {
  const normalizedEmail = normalizeAdminEmail(email);
  const plainPassword = String(password || '');

  return (
    getConfiguredAdminAccounts(env).find(
      (account) => account.email === normalizedEmail && account.password === plainPassword
    ) || null
  );
};

const isAdminUser = (user) =>
  Boolean(user?.isAdmin) || String(user?.role || '').trim().toLowerCase() === 'admin';

module.exports = {
  DEFAULT_ADMIN_ACCOUNTS,
  DEFAULT_PRIMARY_ADMIN,
  findConfiguredAdminAccount,
  getConfiguredAdminAccounts,
  isAdminUser,
  normalizeAdminEmail,
};
