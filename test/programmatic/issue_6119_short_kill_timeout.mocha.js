process.env.NODE_ENV = 'test';

var PM2    = require('../..');
var God    = require('../../lib/God');
var should = require('should');
var Common = require('../../lib/Common');
var path   = require('path');
var spawnSync = require('child_process').spawnSync;

process.chdir(__dirname);

var pm2 = new PM2.custom();

function conf(opts) {
  var c = Common.prepareAppConf({ cwd: process.cwd() }, Object.assign({
    script       : '../fixtures/ignore-sigint-ready.js',
    name         : 'short-kill-timeout',
    instances    : 1,
    exec_mode    : 'fork_mode',
    wait_ready   : true,
    listen_timeout : 4000
  }, opts));
  return Array.isArray(c) ? c[0] : c;
}

function isAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch(e) { return false; }
}

function waitFor(pred, ms, cb) {
  var start = Date.now();
  (function tick() {
    var v = pred();
    if (v) return cb(null, v);
    if (Date.now() - start > ms)
      return cb(new Error('timeout'));
    setTimeout(tick, 25);
  })();
}

describe('#6119 short kill_timeout', function() {
  this.timeout(15000);

  var pm_id;

  afterEach(function(done) {
    if (pm_id === undefined || !God.clusters_db[pm_id]) {
      pm_id = undefined;
      return done();
    }
    God.deleteProcessId(pm_id, function() {
      pm_id = undefined;
      done();
    });
  });

  it('reports a dead process as killed when kill_timeout < kill_retry_time', function(done) {
    var g = { clusters_db: {} };
    require('../../lib/God/Methods.js')(g);

    var alive = true;
    var orig_kill = process.kill;
    g.checkProcess = function() { return alive; };
    process.kill = function(pid, signal) {
      if (pid === 424242) {
        if (signal === 'SIGKILL') alive = false;
        return true;
      }
      return orig_kill.apply(process, arguments);
    };

    g.processIsDead(424242, {
      pm_id           : 0,
      kill_timeout    : 1,
      kill_retry_time : 100,
      _tree_pids      : [424242]
    }, function(err, res) {
      process.kill = orig_kill;
      try {
        should(err).not.be.ok();
        should(res).be.true();
      } catch(e) { return done(e); }
      done();
    });
  });

  it('caps the post-SIGKILL polling delay when kill_retry_time is huge', function(done) {
    var g = { clusters_db: {} };
    require('../../lib/God/Methods.js')(g);

    var alive = true;
    var orig_kill = process.kill;
    g.checkProcess = function() { return alive; };
    process.kill = function(pid, signal) {
      if (pid === 424243) {
        if (signal === 'SIGKILL') {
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
      kill_retry_time : 60000,
      _tree_pids      : [424243]
    }, function(err, res) {
      process.kill = orig_kill;
      try {
        should(err).not.be.ok();
        should(res).be.true();
        (Date.now() - start).should.be.below(1500);
      } catch(e) { return done(e); }
      done();
    });
  });

  it('keeps a minimum SIGKILL grace period with PM2_KILL_TIMEOUT=1', function(done) {
    var res = spawnSync(process.execPath, [
      path.resolve(__dirname, '../fixtures/issue-6119-sigkill-wait.js')
    ], {
      env     : Object.assign({}, process.env, { PM2_KILL_TIMEOUT : '1' }),
      encoding: 'utf8',
      timeout : 5000
    });
    try {
      should(res.status).eql(0, res.stderr || res.stdout);
    } catch(e) { return done(e); }
    done();
  });

  it('does not revive a wait_ready worker stopped before its exit event', function(done) {
    var c = Common.prepareAppConf({ cwd : process.cwd() }, {
      script         : '../fixtures/issue-6178-late-ready.js',
      name           : 'stopped-before-exit',
      exec_mode      : 'fork_mode',
      instances      : 1,
      wait_ready     : true,
      listen_timeout : 3000,
      kill_timeout   : 80,
      autostart      : true,
      env            : { READY_MS : '5000', EXIT_MS : '150' }
    });
    if (Array.isArray(c)) c = c[0];

    var old_pid;

    function onBooted(packet) {
      if (!packet || packet.raw !== 'booted') return;
      if (!packet.process || packet.process.name !== 'stopped-before-exit') return;
      God.bus.removeListener('process:msg', onBooted);

      var proc = God.findByName('stopped-before-exit')[0];
      if (!proc) return done(new Error('worker not found'));
      pm_id = proc.pm2_env.pm_id;
      old_pid = proc.process.pid;

      var orig_killProcess = God.killProcess;
      God.killProcess = function(pid, pm2_env, cb) {
        God.killProcess = orig_killProcess;
        try { process.kill(pid, 'SIGINT'); } catch(e) {}
        setImmediate(function() { cb(null, true); });
      };

      God.stopProcessId(pm_id, function(err) {
        try {
          should(err).not.be.ok();
          proc.pm2_env.status.should.eql('stopped');
          proc.process.pid.should.eql(0);
          isAlive(old_pid).should.be.true();
        } catch(e) { return done(e); }

        setTimeout(function() {
          try {
            God.clusters_db[pm_id].pm2_env.status.should.eql('stopped');
            God.clusters_db[pm_id].process.pid.should.eql(0);
            isAlive(old_pid).should.be.false();
          } catch(e) { return done(e); }
          done();
        }, 500);
      });
    }

    God.bus.on('process:msg', onBooted);
    God.prepare(c, function() {});
  });

  it('stops cleanly while waiting for a delayed restart', function(done) {
    var c = Common.prepareAppConf({ cwd : process.cwd() }, {
      script         : '../fixtures/issue-6178-late-ready.js',
      name           : 'restart-delay-stop',
      exec_mode      : 'fork_mode',
      instances      : 1,
      wait_ready     : true,
      listen_timeout : 3000,
      restart_delay  : 500,
      kill_timeout   : 100,
      autostart      : true,
      env            : { READY_MS : '10', EXIT_MS : '100' }
    });
    if (Array.isArray(c)) c = c[0];

    God.prepare(c, function(err, procs) {
      if (err) return done(err);
      pm_id = procs[0].pm2_env.pm_id;
      God.clusters_db[pm_id].send('crash');

      waitFor(function() {
        var p = God.clusters_db[pm_id];
        return p && p.pm2_env.status === 'waiting restart' && p;
      }, 3000, function(err) {
        if (err) return done(err);
        try {
          God.clusters_db[pm_id].process.pid.should.eql(0);
        } catch(e) { return done(e); }

        God.stopProcessId(pm_id, function(err) {
          try {
            should(err).not.be.ok();
            God.clusters_db[pm_id].pm2_env.status.should.eql('stopped');
            God.clusters_db[pm_id].process.pid.should.eql(0);
          } catch(e) { return done(e); }

          setTimeout(function() {
            try {
              God.clusters_db[pm_id].pm2_env.status.should.eql('stopped');
              God.clusters_db[pm_id].process.pid.should.eql(0);
            } catch(e) { return done(e); }
            done();
          }, 600);
        });
      });
    });
  });

  it('rejects sending a signal to a process without a pid', function(done) {
    var c = Common.prepareAppConf({ cwd : process.cwd() }, {
      script         : '../fixtures/issue-6178-late-ready.js',
      name           : 'signal-no-pid',
      exec_mode      : 'fork_mode',
      instances      : 1,
      wait_ready     : true,
      listen_timeout : 3000,
      restart_delay  : 500,
      kill_timeout   : 100,
      autostart      : true,
      env            : { READY_MS : '10', EXIT_MS : '100' }
    });
    if (Array.isArray(c)) c = c[0];

    God.prepare(c, function(err, procs) {
      if (err) return done(err);
      pm_id = procs[0].pm2_env.pm_id;
      God.clusters_db[pm_id].send('crash');

      waitFor(function() {
        var p = God.clusters_db[pm_id];
        return p && p.pm2_env.status === 'waiting restart' && p.process.pid === 0 && p;
      }, 3000, function(err) {
        if (err) return done(err);

        var orig_kill = process.kill;
        var killed = [];
        process.kill = function(pid, signal) {
          killed.push(pid);
          if (pid <= 0) throw new Error('nonpositive pid');
          return orig_kill.apply(process, arguments);
        };

        God.sendSignalToProcessId({ process_id : pm_id, signal : 'SIGTERM' }, function(err) {
          process.kill = orig_kill;
          try {
            should(err).be.ok();
            killed.should.eql([]);
          } catch(e) { return done(e); }
          done();
        });
      });
    });
  });

  it('does not orphan a manually started worker during restart_delay', function(done) {
    var c = Common.prepareAppConf({ cwd : process.cwd() }, {
      script         : '../fixtures/issue-6178-late-ready.js',
      name           : 'restart-delay-start',
      exec_mode      : 'fork_mode',
      instances      : 1,
      wait_ready     : true,
      listen_timeout : 3000,
      restart_delay  : 500,
      kill_timeout   : 100,
      autostart      : true,
      env            : { READY_MS : '10', EXIT_MS : '100' }
    });
    if (Array.isArray(c)) c = c[0];

    God.prepare(c, function(err, procs) {
      if (err) return done(err);
      pm_id = procs[0].pm2_env.pm_id;
      God.clusters_db[pm_id].send('crash');

      waitFor(function() {
        var p = God.clusters_db[pm_id];
        return p && p.pm2_env.status === 'waiting restart' && p.process.pid === 0 && p;
      }, 3000, function(err) {
        if (err) return done(err);

        God.startProcessId(pm_id, function(err) {
          if (err) return done(err);
          var started_pid = God.clusters_db[pm_id].process.pid;
          try {
            started_pid.should.be.above(0);
            God.clusters_db[pm_id].pm2_env.status.should.eql('online');
          } catch(e) { return done(e); }

          setTimeout(function() {
            try {
              God.clusters_db[pm_id].process.pid.should.eql(started_pid);
              God.clusters_db[pm_id].pm2_env.status.should.eql('online');
              isAlive(started_pid).should.be.true();
            } catch(e) {
              try { process.kill(started_pid, 'SIGKILL'); } catch(e2) {}
              return done(e);
            }
            done();
          }, 700);
        });
      });
    });
  });

  [80, 1].forEach(function(timeout) {
    it('restarts a process ignoring SIGINT with kill_timeout=' + timeout, function(done) {
      God.prepare(conf({ kill_timeout : timeout }), function(err, procs) {
        if (err) return done(err);
        pm_id = procs[0].pm2_env.pm_id;
        var old_pid = God.clusters_db[pm_id].process.pid;

        God.restartProcessId({ id : pm_id }, function(err) {
          if (err) return done(err);
          try {
            God.clusters_db[pm_id].pm2_env.status.should.eql('online');
            var new_pid = God.clusters_db[pm_id].process.pid;
            new_pid.should.not.eql(old_pid);
            isAlive(old_pid).should.be.false();
            isAlive(new_pid).should.be.true();
          } catch(e) { return done(e); }
          done();
        });
      });
    });
  });
});
