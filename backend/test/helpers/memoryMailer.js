function createMemoryMailer() {
  const messages = [];
  let failure = null;

  return {
    messages,

    failWith(err) {
      failure = err;
    },

    resetFailure() {
      failure = null;
    },

    async sendAccessLink(message) {
      if (failure) {
        throw failure;
      }
      messages.push(message);
    },

    close() {},
  };
}

module.exports = { createMemoryMailer };
