
const PM2 = require('../..');
const should = require('should');

describe('Modules programmatic testing', function() {
  this.timeout(30000);
  var pm2;

  after(function(done) {
    pm2.kill(done);
  });

  it('should instanciate PM2', function() {
    pm2 = new PM2.custom({
      daemon_mode : true
    });
  });

  it('should install a module', function(done) {
    pm2.install('pm2-server-monit', function(err, apps) {
      should(err).eql(null);
      should(apps.length).eql(1);
      var pm2_env = apps[0].pm2_env;
      should.exist(pm2_env);
      done();
    });
  });

  it.skip('should run post install command', function(done) {
    var fs = require('fs');
    var ec = {};
    ec.dependencies = new Array();
    ec.dependencies.push('pm2-server-monit');
    ec.post_install = {};
    ec.post_install['pm2-server-monit'] = 'echo "test passed!"';
    fs.appendFileSync('test.json', JSON.stringify(ec));
    pm2.install('test.json', function() {
      fs.unlinkSync('test.json');
      done();
    });
  });

  it('should list one module', function(done) {
    pm2.list(function(err, apps) {
      should(err).eql(null);
      should(apps.length).eql(1);
      var pm2_env = apps[0].pm2_env;
      should(pm2_env.status).eql('online');
      done();
    });
  });

  it('should uninstall all modules', function(done) {
    pm2.uninstall('all', function(err, apps) {
      done();
    });
  });
});

describe('Module installer without npm', function () {
  it('should use pnpm when it is the only available installer', async function () {
    var assert = require('node:assert/strict');
    var childProcess = require('node:child_process');
    var fs = require('node:fs');
    var os = require('node:os');
    var path = require('node:path');
    var mocked = require('node:test').mock;
    var constants = require('../../constants');
    var modulePath = require.resolve('../../lib/API/Modules/NPM');
    var original = require.cache[modulePath];
    var oldPath = process.env.PATH;
    var oldModulePath = constants.DEFAULT_MODULE_PATH;
    var cwd = process.cwd();
    var folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pm2-pnpm-'));
    var pnpm = process.platform === 'win32' ? 'pnpm.exe' : 'pnpm';
    fs.writeFileSync(path.join(folder, pnpm), '', { mode: 0o755 });

    try {
      process.env.PATH = folder;
      constants.DEFAULT_MODULE_PATH = folder;
      delete require.cache[modulePath];

      var command = await new Promise(function (resolve, reject) {
        mocked.method(childProcess, 'spawn', function (file, args, options) {
          resolve({ file, args, options });
          return new (require('node:events').EventEmitter)();
        });
        require(modulePath).install({}, 'pm2-pnpm-test', {}, reject);
      });
      assert.equal(command.file && path.basename(command.file).toLowerCase(), pnpm);
      assert.deepEqual(command.args, ['add', 'pm2-pnpm-test']);
      assert.equal(command.options.cwd, path.join(folder, 'pm2-pnpm-test'));

      fs.unlinkSync(path.join(folder, pnpm));
      await assert.rejects(new Promise(function (resolve, reject) {
        require(modulePath).install({}, 'pm2-pnpm-test', {}, function (err) {
          if (err) return reject(err);
          resolve();
        });
      }), /Module installation requires npm, Bun, or a standalone pnpm executable/);
    } finally {
      mocked.restoreAll();
      require.cache[modulePath] = original;
      constants.DEFAULT_MODULE_PATH = oldModulePath;
      process.env.PATH = oldPath;
      process.chdir(cwd);
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
