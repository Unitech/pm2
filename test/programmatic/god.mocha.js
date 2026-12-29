
var PM2 = require('../..');
var God = require('../../lib/God');
var EventEmitter = require('events').EventEmitter;
var numCPUs = require('os').cpus().length;
var fs = require('fs');
var path = require('path');
var should = require('should');
var Common = require('../../lib/Common');
var eachLimit = require('async/eachLimit');

var cst = require('../../constants.js');

// Change to current folder
process.chdir(__dirname);

var pm2= new PM2.custom();

/**
 * Description
 * @method getConf
 * @return AssignmentExpression
 */
function getConf() {
  var a = Common.prepareAppConf({ cwd : process.cwd() }, {
    script : '../fixtures/echo.js',
    name : 'echo',
    instances : 2
  });
  return a;
}

function getConf2() {
  return Common.prepareAppConf({ cwd : process.cwd() }, {
    script : '../fixtures/echo2.js',
    instances       : 4,
    exec_mode       : 'cluster_mode',
    name : 'child'
  });
}

function getConf3() {
  return Common.prepareAppConf({ cwd : process.cwd() }, {
    script : '../fixtures/echo3.js',
    instances       : 10,
    exec_mode       : 'cluster_mode',
    name : 'child'
  });
}

function getConf4() {
  return Common.prepareAppConf({ cwd : process.cwd() }, {
    script : '../fixtures/args.js',
    args            : ['-d', '-a'],
    instances       : '1',
    name : 'child'
  });
}

function deleteAll(data, cb) {
  var processes = God.getFormatedProcesses();

  eachLimit(processes, cst.CONCURRENT_ACTIONS, function(proc, next) {
    console.log('Deleting process %s', proc.pm2_env.pm_id);
    God.deleteProcessId(proc.pm2_env.pm_id, function() {
      return next();
    });
    return false;
  }, function(err) {
    if (err) return cb(God.logAndGenerateError(err), {});

    God.clusters_db = null;
    God.clusters_db = {};
    return cb(null, []);
  });
}


describe('God process exit codes', function() {
  function exitEnv(mode, code, signal, stopExitCodes) {
    var method = mode === 'cluster_mode' ? 'nodeApp' : 'forkMode';
    var launch = God[method];
    var worker = new EventEmitter();
    God[method] = function(env, cb) {
      worker.pm2_env = env;
      worker.process = { pid: 0 };
      cb(null, worker);
    };

    try {
      God.executeApp({
        pm_id: 'exit-test',
        name: 'test',
        exec_mode: mode,
        autostart: true,
        autorestart: !!stopExitCodes,
        stop_exit_codes: stopExitCodes,
        vizion: false,
        pm_exec_path: __filename
      });
      if (mode === 'cluster_mode') worker.emit('online');
      worker.emit('exit', code, signal);
      return worker.pm2_env;
    } finally {
      if (worker.pm2_env) clearTimeout(worker.pm2_env.restart_task);
      God[method] = launch;
      delete God.clusters_db['exit-test'];
    }
  }

  it('reports SIGABRT as a non-zero exit status in fork mode', function() {
    exitEnv('fork_mode', null, 'SIGABRT').exit_code.should.equal(134);
  });

  it('reports SIGTERM as a non-zero exit status in cluster mode', function() {
    exitEnv('cluster_mode', null, 'SIGTERM').exit_code.should.equal(143);
  });

  it('preserves ordinary exit codes', function() {
    exitEnv('cluster_mode', 0, null).exit_code.should.equal(0);
    exitEnv('fork_mode', 42, null).exit_code.should.equal(42);
  });

  it('matches stop_exit_codes against the signal status', function() {
    should.exist(exitEnv('fork_mode', null, 'SIGABRT', [0]).restart_task);
    should.not.exist(exitEnv('fork_mode', null, 'SIGABRT', [134]).restart_task);
  });
});

describe('God', function() {
  this.timeout(30000);
  before(function(done) {
    pm2.connect(function() {
      deleteAll({}, function(err, dt) {
        done()
      });
    });
  });

  it('should have right properties', function() {
    God.should.have.property('configuration');
    God.should.have.property('prepare');
    God.should.have.property('ping');
    God.should.have.property('dumpProcessList');
    God.should.have.property('getProcesses');
    God.should.have.property('getMonitorData');
    God.should.have.property('getFormatedProcesses');
    God.should.have.property('checkProcess');
    God.should.have.property('reloadLogs');
    God.should.have.property('stopProcessId');
    God.should.have.property('sendSignalToProcessId');
    God.should.have.property('sendSignalToProcessName');
  });

  describe('One process', function() {
    var proc, pid;

    it('should fork one process', function(done) {
      God.prepare(getConf(), function(err, procs) {
        should(err).be.null();
	      procs[0].pm2_env.status.should.be.equal('online');
        var a = God.getFormatedProcesses()
	      God.getFormatedProcesses().length.should.equal(2);
	      done();
      });
    });
  });

  describe('Process State Machine', function() {
    var clu, pid;

    before(function(done) {
      deleteAll({}, function(err, dt) {
        done();
      });
    });
    it('should start a process', function(done) {
      God.prepare(getConf(), function(err, procs) {
        clu = procs[0];

        pid = clu.pid;
	      procs[0].pm2_env.status.should.be.equal('online');
	      done();
      });
    });

    it('should stop a process and keep in database on state stopped', function(done) {
      God.stopProcessId(clu.pm2_env.pm_id, function(err, proc) {
        proc.pm2_env.status.should.be.equal('stopped');
        God.checkProcess(proc.pid).should.be.equal(false);
        done();
      });
    });

    it('should restart the same process and set it as state online and be up', function(done) {
      God.restartProcessId({id:clu.pm2_env.pm_id}, function(err, dt) {
        var proc = God.findProcessById(clu.pm2_env.pm_id);
        proc.pm2_env.status.should.be.equal('online');
        God.checkProcess(proc.process.pid).should.be.equal(true);
        done();
      });
    });

    it('should stop and delete a process id', function(done) {
      var old_pid = clu.pid;
      God.deleteProcessId(clu.pm2_env.pm_id, function(err, dt) {
        var proc = God.findProcessById(clu.pm2_env.pm_id);
        God.checkProcess(old_pid).should.be.equal(false);
        God.getFormatedProcesses().length.should.be.equal(1);
        done();
      });
    });

  });


  describe('Reload - cluster', function() {

    before(function(done) {
      deleteAll({}, function(err, dt) {
        done();
      });
    });

    it('should launch app', function(done) {
      God.prepare(getConf2(), function(err, procs) {
	      var processes = God.getFormatedProcesses();

        setTimeout(function() {
          processes.length.should.equal(4);
          processes.forEach(function(proc) {
            proc.pm2_env.restart_time.should.eql(0);
          });
          done();
        }, 1000);
      });
    });

  });

  describe('Multi launching', function() {
    before(function(done) {
      deleteAll({}, function(err, dt) {
        done();
      });
    });

    afterEach(function(done) {
      deleteAll({}, function(err, dt) {
        done();
      });
    });

    it('should launch multiple processes depending on CPUs available', function(done) {
      God.prepare(Common.prepareAppConf({cwd : process.cwd() }, {
        script : '../fixtures/echo.js',
        name : 'child',
        instances:3
      }), function(err, procs) {
	      God.getFormatedProcesses().length.should.equal(3);
        procs.length.should.equal(3);
        done();
      });
    });

    it('should start maximum processes depending on CPU numbers', function(done) {
      God.prepare(getConf3(), function(err, procs) {
	      God.getFormatedProcesses().length.should.equal(10);
        procs.length.should.equal(10);
        done();
      });
    });

    it('should dump process list', function(done) {
      God.prepare(Common.prepareAppConf({cwd : process.cwd() }, {
        script    : '../fixtures/echo.js',
        name      : 'child',
        instances : 3
      }), function(err, procs) {
        God.getFormatedProcesses().length.should.equal(3);
        procs.length.should.equal(3);

        God.dumpProcessList(function(err) {
          should(err).be.null();
          var apps = fs.readFileSync(cst.DUMP_FILE_PATH);
          apps = JSON.parse(apps);
          apps.length.should.equal(3);
          done();
        });
      });
    });

    it('should handle arguments', function(done) {
      God.prepare(getConf4(), function(err, procs) {
        setTimeout(function() {
          God.getFormatedProcesses()[0].pm2_env.restart_time.should.eql(0);
          done();
        }, 2000);
      });
    });

  });

  it('should report pm2 version', function(done) {
    God.getVersion({}, function(err, version) {
      version.should.not.be.null();
      done();
    });
  });

  it('should get monitor data', function(done) {
    var f = require('child_process').fork('../fixtures/echo.js')

    var processes = [
      // stopped status
      {
        pm2_env: {status: cst.STOPPED_STATUS}
      },
      // axm pid
      {
        pm2_env: {
          status: cst.ONLINE_STATUS, axm_options: {pid: process.pid}
        }
      },
      // axm pid is NaN
      {
        pm2_env: {
          status: cst.ONLINE_STATUS, axm_options: {pid: 'notanumber'}
        }
      },
      {
        pm2_env: {
          status: cst.ONLINE_STATUS
        },
        pid: f.pid
      },
      // online without pid (spawn failed): must not blank the others #6135
      {
        pm2_env: {
          status: cst.ONLINE_STATUS
        }
      }
    ]

    // mock
    var g = {
      getFormatedProcesses: function() {
        return processes
      }
    }

    require('../../lib/God/ActionMethods.js')(g)

    g.getMonitorData({}, function(err, procs) {
      should(err).be.null();
      procs.length.should.be.equal(processes.length);
      procs[0].monit.should.be.deepEqual({memory: 0, cpu: 0});
      procs[1].monit.memory.should.be.greaterThan(0);
      procs[2].monit.should.be.deepEqual({memory: 0, cpu: 0});
      procs[3].monit.memory.should.be.greaterThan(0);
      procs[4].monit.should.be.deepEqual({memory: 0, cpu: 0});
      f.kill()
      done()
    })
  });

  it('should not leak /proc/<pid>/stat fds on overlapping getMonitorData calls', function(done) {
    if (process.platform !== 'linux') return this.skip();

    var cp = require('child_process');
    var statFds = function() {
      return fs.readdirSync('/proc/self/fd').filter(function(fd) {
        try {
          return /^\/proc\/\d+\/stat$/.test(fs.readlinkSync('/proc/self/fd/' + fd));
        } catch(e) { return false; }
      }).length;
    };
    var before = statFds();
    var seen = 0;
    var round = 0;
    var g = {};

    require('../../lib/God/ActionMethods.js')(g);

    (function next() {
      if (round++ === 10) {
        // pidusage keeps at most one fd per pid (closed after 60s)
        (statFds() - before).should.be.belowOrEqual(seen);
        return done();
      }
      var kids = [0, 1, 2, 3, 4].map(function() { return cp.spawn('sleep', ['30']); });
      var processes = kids.map(function(k) {
        return { pm2_env: { status: cst.ONLINE_STATUS }, pid: k.pid };
      });
      seen += kids.length;
      g.getFormatedProcesses = function() { return processes; };

      eachLimit([0, 1, 2], 3, function(i, next) {
        g.getMonitorData({}, function(err, procs) {
          should(err).be.null();
          procs[0].monit.memory.should.be.greaterThan(0);
          next();
        });
      }, function() {
        kids.forEach(function(k) { k.kill(); });
        next();
      });
    })();
  });
});
