/**
 * #5218 - the pid file keeps the trailing number of an app name or pid_file.
 *
 * God.executeApp ends the pid path with the pm_id. It used to replace any
 * trailing -<number> with it, so app-2020.pid became app-0.pid. Only a process
 * coming from a scale or a dump already has a pm_id there to replace.
 */

var PM2    = require('../..');
var cst    = require('../../constants.js');
var should = require('should');
var fs     = require('fs');
var os     = require('os');
var path   = require('path');

var PID_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pm2-5218-'));

// pid path of each app, without the pm_id
var BASE = {
  'app-2020' : path.join(cst.DEFAULT_PID_PATH, 'app-2020'),
  'worker'   : path.join(PID_DIR, 'custom-42')
};

describe('#5218 pid path keeps a trailing number', function() {
  this.timeout(30000);

  var pm2 = new PM2.custom({
    cwd : path.join(__dirname, '../fixtures')
  });

  // every process has its own pm_id at the end of its pid path, once
  function checkPidPaths(base, count, done) {
    pm2.list(function(err, list) {
      if (err) return done(err);
      try {
        list.length.should.eql(count);
        list.forEach(function(proc) {
          proc.pm2_env.pm_pid_path.should.eql(base[proc.name] + '-' + proc.pm_id + '.pid');
          fs.readFileSync(proc.pm2_env.pm_pid_path, 'utf8').should.eql(String(proc.pid));
        });
      } catch (e) { return done(e); }
      done();
    });
  }

  // same list with new pm_ids: the daemon does not reuse those of deleted processes
  function resurrect(cb) {
    pm2.delete('all', function(err) {
      if (err) return cb(err);
      pm2.resurrect(cb);
    });
  }

  before(function(done) {
    pm2.connect(function() {
      pm2.delete('all', function() { done(); });
    });
  });

  after(function(done) {
    pm2.delete('all', function() {
      pm2.clearDump(function() {
        fs.rmSync(PID_DIR, { recursive: true, force: true });
        pm2.kill(done);
      });
    });
  });

  it('should keep the number when instance_var sets restart_time before launch', function(done) {
    pm2.start({
      script       : './echo.js',
      name         : 'app-2020',
      exec_mode    : 'fork',
      instances    : 2,
      instance_var : 'restart_time'
    }, function(err) {
      should(err).be.null();
      checkPidPaths(BASE, 2, function(err) {
        if (err) return done(err);
        pm2.delete('app-2020', done);
      });
    });
  });

  it('should keep the number of an app name', function(done) {
    pm2.start({
      script    : './echo.js',
      name      : 'app-2020',
      exec_mode : 'fork',
      instances : 2
    }, function(err) {
      should(err).be.null();
      checkPidPaths(BASE, 2, done);
    });
  });

  it('should keep the number of a pid_file', function(done) {
    pm2.start({
      script   : './echo.js',
      name     : 'worker',
      pid_file : path.join(PID_DIR, 'custom-42.pid')
    }, function(err) {
      should(err).be.null();
      checkPidPaths(BASE, 3, done);
    });
  });

  it('should only replace the pm_id on scale', function(done) {
    pm2.scale('worker', 3, function(err) {
      should(err).be.null();
      checkPidPaths(BASE, 5, done);
    });
  });

  it('should only replace the pm_id on resurrect', function(done) {
    pm2.dump(function(err) {
      should(err).be.null();
      resurrect(function(err) {
        should(err).be.null();
        checkPidPaths(BASE, 5, done);
      });
    });
  });

  it('should still replace the pm_id of a dump saved before the fix', function(done) {
    // what pm2 <= 7.1.4 saved for these apps: app-<pm_id>.pid, custom-<pm_id>.pid
    var old_base = {
      'app-2020' : path.join(cst.DEFAULT_PID_PATH, 'app'),
      'worker'   : path.join(PID_DIR, 'custom')
    };

    pm2.dump(function(err) {
      should(err).be.null();

      var dump = JSON.parse(fs.readFileSync(cst.DUMP_FILE_PATH));
      dump.forEach(function(app, i) {
        app.pm_pid_path = old_base[app.name] + '-' + i + '.pid';
      });
      fs.writeFileSync(cst.DUMP_FILE_PATH, JSON.stringify(dump));

      resurrect(function(err) {
        should(err).be.null();
        checkPidPaths(old_base, 5, done);
      });
    });
  });
});
