/**
 * Options written in snake_case and set to false or 0 used to be dropped by
 * Config.validateJSON, so the app ran with the default value instead.
 */

process.env.PM2_WORKER_INTERVAL = 200;

const PM2    = require('../..');
const should = require('should');
const path   = require('path');

describe('Falsy options in snake_case (#6204)', function() {
  this.timeout(30000);

  const fixtures = path.join(__dirname, 'fixtures', 'exp-backoff');
  const alive = path.join(__dirname, '..', 'fixtures', 'child.js');
  const pm2 = new PM2.custom();

  function start(opts, cb) {
    pm2.start(opts, function(err) {
      should(err).be.null();
      cb();
    });
  }

  function getProc(cb) {
    pm2.list(function(err, procs) {
      should(err).be.null();
      procs.length.should.eql(1);
      cb(procs[0]);
    });
  }

  before(function(done) {
    pm2.delete('all', () => done());
  });

  afterEach(function(done) {
    pm2.delete('all', () => done());
  });

  after(function(done) {
    pm2.kill(done);
  });

  it('should not restart a crashing app with max_restarts: 0', function(done) {
    start({ script: path.join(fixtures, 'throw-stable.js'), max_restarts: 0 }, function() {
      setTimeout(function() {
        getProc(function(proc) {
          proc.pm2_env.max_restarts.should.eql(0);
          proc.pm2_env.status.should.eql('errored');
          proc.pm2_env.restart_time.should.eql(0);
          done();
        });
      }, 2500);
    });
  });

  it('should keep merge_logs: false in fork mode', function(done) {
    start({ script: alive, merge_logs: false }, function() {
      getProc(function(proc) {
        proc.pm2_env.merge_logs.should.eql(false);
        done();
      });
    });
  });

  it('should set no memory limit with max_memory_restart: 0', function(done) {
    start({ script: alive, max_memory_restart: 0 }, function() {
      setTimeout(function() {
        getProc(function(proc) {
          proc.pm2_env.status.should.eql('online');
          proc.pm2_env.restart_time.should.eql(0);
          done();
        });
      }, 2500);
    });
  });

  it('should still use restart_delay with exp_backoff_restart_delay: 0', function(done) {
    start({
      script: path.join(fixtures, 'throw-stable.js'),
      restart_delay: 20000,
      exp_backoff_restart_delay: 0
    }, function() {
      setTimeout(function() {
        getProc(function(proc) {
          proc.pm2_env.status.should.eql('waiting restart');
          proc.pm2_env.restart_time.should.eql(0);
          done();
        });
      }, 2500);
    });
  });
});
