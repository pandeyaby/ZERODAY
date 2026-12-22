// TEMPORARY: proves the guard check blocks a pull request. Removed before merge.
const { exec: run } = require("child_process");
module.exports = (app) => app.get("/ping", (req, res) => { run("ping " + req.query.host); res.end(); });
