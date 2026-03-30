const runInBackground = (label, task) => {
  setImmediate(async () => {
    try {
      await Promise.resolve().then(task);
    } catch (error) {
      console.warn(`[BackgroundTask:${label}]`, error?.message || error);
    }
  });
};

module.exports = {
  runInBackground,
};
