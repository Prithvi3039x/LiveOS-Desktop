const { classifyWithCaching } = require("./categoryService");

async function classifyActivity(appOrActivity, maybeTitle, maybeDomain) {
  const activity =
    typeof appOrActivity === "object" && appOrActivity !== null
      ? appOrActivity
      : { app: appOrActivity, title: maybeTitle, domain: maybeDomain };

  return classifyWithCaching(activity);
}

module.exports = {
  classifyActivity,
};
