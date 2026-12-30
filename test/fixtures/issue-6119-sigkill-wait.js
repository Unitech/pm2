/**
 * Run with PM2_KILL_TIMEOUT=1: the post-SIGKILL wait must keep its own
 * minimum grace period instead of shrinking to 1ms (#6119).
 */
var cst = require('../../constants.js');

if (Number(cst.KILL_TIMEOUT) !== 1) {
  console.error('PM2_KILL_TIMEOUT=1 was not applied, got ' + cst.KILL_TIMEOUT);
  process.exit(1);
}

var g = { clusters_db: {} };
require('../../lib/God/Methods.js')(g);

var alive = true;
var orig_kill = process.kill;

g.checkProcess = function() { return alive; };
process.kill = function(pid, signal) {
  if (pid === 424243) {
    if (signal === 'SIGKILL') {
      // the process exits 200ms after SIGKILL
      setTimeout(function() { alive = false; }, 200);
    }
    return true;
  }
  return orig_kill.apply(process, arguments);
};

var start = Date.now();
g.processIsDead(424243, {
  pm_id           : 1,
  kill_timeout    : 1,
  kill_retry_time : 100,
  _tree_pids      : [424243]
}, function(err, res) {
  process.kill = orig_kill;
  var elapsed = Date.now() - start;

  if (err || res !== true) {
    console.error('processIsDead failed: ' + JSON.stringify({ err : err, res : res, elapsed : elapsed }));
    process.exit(1);
  }
  if (elapsed > 1500) {
    console.error('processIsDead took too long: ' + elapsed + 'ms');
    process.exit(1);
  }
  console.log('OK ' + elapsed + 'ms');
  process.exit(0);
});
