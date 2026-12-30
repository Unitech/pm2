/**
 * Copyright 2013-present the PM2 project authors. All rights reserved.
 * Use of this source code is governed by a license that
 * can be found in the LICENSE file.
 */
'use strict';

/**
 * @file Utilities for PM2
 * @author Alexandre Strzelewicz <as@unitech.io>
 * @project PM2
 */
var p             = require('path');
var treekill      = require('../TreeKill');
var cst           = require('../../constants.js');

/**
 * Description
 * @method exports
 * @param {} God
 * @return
 */
module.exports = function(God) {

  /**
   * Description
   * @method logAndGenerateError
   * @param {} err
   * @return NewExpression
   */
  God.logAndGenerateError = function(err) {
    // Is an Error object
    if (err instanceof Error) {
      console.trace(err);
      return err;
    }
    // Is a JSON or simple string
    console.error(err);
    return new Error(err);
  };

  /**
   * Utility functions
   * @method getProcesses
   * @return MemberExpression
   */
  God.getProcesses = function() {
    return God.clusters_db;
  };

  God.getFormatedProcess = function getFormatedProcesses(id) {
    if (God.clusters_db[id])
      return {
        pid     : God.clusters_db[id].process.pid,
        name    : God.clusters_db[id].pm2_env.name,
        pm2_env : God.clusters_db[id].pm2_env,
        pm_id   : God.clusters_db[id].pm2_env.pm_id
      };
    return {};
  };

  /**
   * Get formated processes
   * @method getFormatedProcesses
   * @return {Array} formated processes
   */
  God.getFormatedProcesses = function getFormatedProcesses() {
    var keys = Object.keys(God.clusters_db);
    var arr  = new Array();
    var kl   = keys.length;

    for (var i = 0; i < kl; i++) {
      var key = keys[i];

      if (!God.clusters_db[key]) continue;
      // Avoid _old type pm_ids
      if (isNaN(God.clusters_db[key].pm2_env.pm_id)) continue;

      arr.push({
        pid     : God.clusters_db[key].process.pid,
        name    : God.clusters_db[key].pm2_env.name,
        pm2_env : God.clusters_db[key].pm2_env,
        pm_id   : God.clusters_db[key].pm2_env.pm_id
      })
    }
    return arr;
  };

  /**
   * Description
   * @method findProcessById
   * @param {} id
   * @return ConditionalExpression
   */
  God.findProcessById = function findProcessById(id) {
    return God.clusters_db[id] ? God.clusters_db[id] : null;
  };

  /**
   * Description
   * @method findByName
   * @param {} name
   * @return arr
   */
  God.findByName = function(name) {
    var db = God.clusters_db;
    var arr = [];

    if (name == 'all') {
      for (var key in db) {
        // Avoid _old_proc process style
        if (typeof(God.clusters_db[key].pm2_env.pm_id) === 'number')
          arr.push(db[key]);
      }
      return arr;
    }

    for (var key in db) {
      if (God.clusters_db[key].pm2_env.name == name ||
          God.clusters_db[key].pm2_env.pm_exec_path == p.resolve(name)) {
        arr.push(db[key]);
      }
    }
    return arr;
  };

  /**
   * Check if a process is alive in system processes
   * Return TRUE if process online
   * @method checkProcess
   * @param {} pid
   * @return
   */
  God.checkProcess = function(pid) {
    if (!pid) return false;

    try {
      // Sending 0 signal do not kill the process
      process.kill(pid, 0);
      return true;
    }
    catch (err) {
      return false;
    }
  };

  /**
   * Description
   * @method processIsDead
   * @param {} pid
   * @param {} cb
   * @return Literal
   */
  God.processIsDead = function(pid, pm2_env, cb, sigkill) {
    if (!pid) return cb({type : 'param:missing', msg : 'no pid passed'});

    var timeout         = null;
    var kill_timeout    = (pm2_env && pm2_env.kill_timeout) ? pm2_env.kill_timeout : cst.KILL_TIMEOUT;
    var kill_retry_time = (pm2_env && pm2_env.kill_retry_time) ? pm2_env.kill_retry_time : cst.KILL_RETRY_TIME;
    var treePids        = pm2_env._tree_pids || [pid];

    // Even after SIGKILL a large process can take a while to exit: give it a
    // fixed minimum grace period independent of the configurable graceful
    // timeout (PM2_KILL_TIMEOUT / kill_timeout can be 1ms) while polling for
    // early completion
    var wait_timeout = sigkill ? Math.max(kill_timeout, cst.SIGKILL_TIMEOUT) : kill_timeout;
    // Poll before the deadline so a kill_timeout below kill_retry_time still
    // gets liveness checks; after SIGKILL never let a huge kill_retry_time hide
    // an exit for half of it (poll at most every 100ms)
    var retry_time = sigkill ? Math.min(kill_retry_time, cst.KILL_RETRY_TIME, 100) : kill_retry_time;
    var poll_interval = Math.max(1, Math.min(retry_time, Math.floor(wait_timeout / 2) || 1));

    function allDead() {
      // The root process is only considered dead once handleExit has processed
      // its exit event and cleared the pid: before that a Linux zombie can
      // still answer process.kill(pid, 0), and returning success early would
      // let stopProcessId finalize the status before exit handling finishes.
      if (pm2_env.pm_id !== undefined && God.clusters_db) {
        var proc = God.clusters_db[pm2_env.pm_id];
        if (proc && proc.process) {
          if (proc.process.pid === pid)
            return false;
          if (proc.process.pid === 0) {
            // root reaped: still wait for any child in the tree
            for (var j = 0; j < treePids.length; j++) {
              if (treePids[j] === pid) continue;
              if (God.checkProcess(treePids[j]) !== false)
                return false;
            }
            return true;
          }
        }
      }
      for (var i = 0; i < treePids.length; i++) {
        if (God.checkProcess(treePids[i]) !== false)
          return false;
      }
      return true;
    }

    function survivors() {
      return treePids.filter(function(p) {
        return God.checkProcess(p) !== false;
      });
    }

    // _tree_pids only has to outlive this kill sequence. Left on pm2_env it
    // would follow the process into its next incarnation: exported to the
    // cluster worker's process.env by ProcessContainer.js, and reused as the
    // pid list of a later kill that skips treekill (shutdown_with_message).
    function done(err, res) {
      delete pm2_env._tree_pids;
      return cb(err, res);
    }

    if (allDead()) return done(null, true);

    var timer = setInterval(function() {
      if (allDead()) {
        console.log('pid=%d msg=process tree killed (%d pids)', pid, treePids.length);
        clearTimeout(timeout);
        clearInterval(timer);
        return done(null, true);
      }
      console.log('pid=%d msg=failed to kill - retrying in %dms', pid, poll_interval);
      return false;
    }, poll_interval);

    timeout = setTimeout(function() {
      clearInterval(timer);
      // the last interval tick and the timeout can race
      if (allDead()) {
        console.log('pid=%d msg=process tree killed (%d pids)', pid, treePids.length);
        return done(null, true);
      }
      if (sigkill) {
        console.log('Process with pid %d could not be killed', pid);
        return done({type : 'timeout', msg : 'timeout'});
      }
      else {
        var alive = survivors();
        console.log('Process with pid %d still alive after %sms, sending SIGKILL to %d remaining pids...', pid, kill_timeout, alive.length);

        alive.forEach(function(p) {
          try {
            process.kill(parseInt(p), 'SIGKILL');
          } catch(e) {
            if (e.code !== 'ESRCH')
              console.error('[SIGKILL] %s pid can not be killed', p, e.stack, e.message);
          }
        });
        return God.processIsDead(pid, pm2_env, cb, true);
      }
    }, wait_timeout);
    return false;
  };

  /**
   * Description
   * @method killProcess
   * @param int pid
   * @param Object pm2_env
   * @param function cb
   * @return CallExpression
   */
  God.killProcess = function(pid, pm2_env, cb) {
    if (!pid) return cb({msg : 'no pid passed or null'});

    // Only the treekill branch below may provide the pid list processIsDead
    // waits on: any earlier one belongs to another kill, its pids may be recycled
    delete pm2_env._tree_pids;

    if (typeof(pm2_env.pm_id) === 'number' &&
        (cst.KILL_USE_MESSAGE || pm2_env.shutdown_with_message == true)) {
      var proc = God.clusters_db[pm2_env.pm_id];

      if (proc && proc.send) {
        try {
          proc.send('shutdown');
        } catch (e) {
          console.error(`[AppKill] Cannot send "shutdown" message to ${pid}`)
          console.error(e.stack, e.message)
        }
        return God.processIsDead(pid, pm2_env, cb);
      }
      else {
        console.log(`[AppKill] ${pid} pid cannot be notified with send()`)
      }
    }

    if (pm2_env.treekill !== true) {
      try {
        process.kill(parseInt(pid), cst.KILL_SIGNAL);
      } catch(e) {
        console.error('[SimpleKill] %s pid can not be killed', pid, e.stack, e.message);
      }
      return God.processIsDead(pid, pm2_env, cb);
    }
    else {
      treekill(parseInt(pid), cst.KILL_SIGNAL, function(err, killedPids) {
        if (Array.isArray(killedPids) && killedPids.length > 0)
          pm2_env._tree_pids = killedPids;
        return God.processIsDead(pid, pm2_env, cb);
      });
    }
  };

  /**
   * Description
   * @method getNewId
   * @return UpdateExpression
   */
  God.getNewId = function() {
    return God.next_id++;
  };

  /**
   * When a process is restarted or reloaded reset fields
   * to monitor unstable starts
   * @method resetState
   * @param {} pm2_env
   * @return
   */
  God.resetState = function(pm2_env) {
    pm2_env.created_at = Date.now();
    pm2_env.unstable_restarts = 0;
    pm2_env.prev_restart_delay = 0;
  };

};
