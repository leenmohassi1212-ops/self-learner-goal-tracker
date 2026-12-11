// An error whose message is a plain sentence the learner can read: what failed and what to do next (rules.md).
class UserFacingError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

module.exports = { UserFacingError };
