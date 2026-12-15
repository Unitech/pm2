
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
  var assert = require('node:assert/strict');
  var childProcess = require('node:child_process');
  var fs = require('node:fs');
  var os = require('node:os');
  var path = require('node:path');
  var constants = require('../../constants');
  var modulePath = require.resolve('../../lib/API/Modules/NPM');
  var original, oldPath, oldModulePath, cwd, folder, spawn;

  beforeEach(function () {
    original = require.cache[modulePath];
    oldPath = process.env.PATH;
    oldModulePath = constants.DEFAULT_MODULE_PATH;
    cwd = process.cwd();
    spawn = childProcess.spawn;
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pm2-pnpm-'));
    constants.DEFAULT_MODULE_PATH = folder;
    delete require.cache[modulePath];
  });

  afterEach(function () {
    this.timeout(60000);
    childProcess.spawn = spawn;
    if (original) require.cache[modulePath] = original;
    else delete require.cache[modulePath];
    constants.DEFAULT_MODULE_PATH = oldModulePath;
    process.env.PATH = oldPath;
    process.chdir(cwd);
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it('should report a missing installer', function (done) {
    process.env.PATH = folder;
    require(modulePath).install({}, 'pm2-pnpm-test', {}, function (err) {
      assert.match(err.message, /requires npm, Bun, or pnpm/);
      done();
    });
  });

  it('should find pnpm and report a spawn error only once', function (done) {
    var pnpm = constants.IS_WINDOWS ? 'pnpm.cmd' : 'pnpm';
    fs.writeFileSync(path.join(folder, pnpm), '', { mode: 0o755 });
    process.env.PATH = folder;
    var failure = new Error('failed to spawn pnpm');
    var calls = 0;
    childProcess.spawn = function (file, args, options) {
      if (constants.IS_WINDOWS) {
        assert.equal(path.basename(options.env.PM2_PNPM).toLowerCase(), pnpm);
        assert.equal(options.env.PM2_PACKAGE, 'pm2-pnpm-test');
      } else {
        assert.equal(path.basename(file), pnpm);
        assert.deepEqual(args, ['add', 'pm2-pnpm-test']);
      }
      assert.equal(options.cwd, path.join(folder, 'pm2-pnpm-test'));
      assert.equal(!!options.shell, !!constants.IS_WINDOWS);
      var child = new (require('node:events').EventEmitter)();
      process.nextTick(function () {
        child.emit('error', failure);
        assert.equal(calls, 1);
        child.emit('close', -1);
        assert.equal(calls, 1);
        done();
      });
      return child;
    };
    require(modulePath).install({}, 'pm2-pnpm-test', {}, function (err) {
      assert.equal(err, failure);
      calls++;
    });
  });

  it('should install and start a module with real pnpm', async function () {
    this.timeout(150000);
    var which = require('../../lib/tools/which');
    if (!which('pnpm')) return this.skip();

    // Hide other installers during selection without removing node from pnpm's PATH.
    var lookup = require.cache[require.resolve('../../lib/tools/which')];
    var installer;
    try {
      lookup.exports = function (name) {
        return name === 'pnpm' ? which(name) : null;
      };
      installer = require(modulePath);
    } finally {
      lookup.exports = which;
    }

    var pm2 = new PM2.custom({ daemon_mode: true });
    var name = 'pm2-server-monit';
    try {
      await new Promise(function (resolve, reject) {
        pm2.connect(function (err) { if (err) reject(err); else resolve(); });
      });
      var apps = await new Promise(function (resolve, reject) {
        installer.install(pm2, name, {}, function (err, result) {
          if (err) return reject(err);
          resolve(result);
        });
      });
      assert.ok(fs.existsSync(path.join(folder, name, 'node_modules', name, 'package.json')));
      assert.equal(apps[0].pm2_env.status, 'online');
    } finally {
      await new Promise(function (resolve) { pm2.uninstall(name, resolve); });
      await new Promise(function (resolve) { pm2.kill(resolve); });
    }
  });
});
