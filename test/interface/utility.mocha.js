
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var Utility = require('../../lib/Utility.js');

describe('Utility', function() {
  describe('.findPackageVersion', function () {
    var root;
    var bin;
    var entry;

    beforeEach(function() {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'pm2-version-'));
      var app = path.join(root, 'lib', 'node_modules', 'demo');
      bin = path.join(app, 'bin');
      entry = path.join(bin, 'demo');
      fs.mkdirSync(bin, { recursive: true });
      fs.writeFileSync(path.join(root, 'package.json'), '{"version":"0.40.1"}');
      fs.writeFileSync(path.join(app, 'package.json'), '{"version":"1.81.4"}');
      fs.writeFileSync(entry, '');
    });

    afterEach(function() {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it('uses the package owning a linked executable, not the install prefix', function() {
      var prefixBin = path.join(root, 'bin');
      var command = path.join(prefixBin, 'demo');
      if (process.platform === 'win32') {
        // Directory junctions work without permission to create file symlinks.
        fs.symlinkSync(bin, prefixBin, 'junction');
      } else {
        fs.mkdirSync(prefixBin);
        fs.symlinkSync(path.relative(prefixBin, entry), command);
      }
      assert.strictEqual(Utility.findPackageVersion(command), '1.81.4');
    });

    it('still finds the nearest package for ordinary and missing files', function() {
      assert.strictEqual(Utility.findPackageVersion(entry), '1.81.4');
      assert.strictEqual(Utility.findPackageVersion(path.join(bin, 'missing')), '1.81.4');
    });
  });

  describe('.getCanonicModuleName', function () {
    it('should get null without invalid parameters', function() {
      assert(Utility.getCanonicModuleName() === null);
      assert(Utility.getCanonicModuleName(/aa/) === null);
      assert(Utility.getCanonicModuleName(111) === null);
      assert(Utility.getCanonicModuleName({}) === null);
    });

    it('should works with all notation', function() {
      assert(Utility.getCanonicModuleName('ma-zal/pm2-slack') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('pm2-slack@1.0.0') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('pm2-slack-1.0.0.tgz') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('ma-zal/pm2-slack') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('ma-zal/pm2-slack#own-branch') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('pm2-slack') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('@org/pm2-slack') === '@org/pm2-slack');
      assert(Utility.getCanonicModuleName('@org/pm2-slack@latest') === '@org/pm2-slack');
      assert(Utility.getCanonicModuleName('git+https://github.com/user/pm2-slack') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('git+https://github.com/user/pm2-slack.git') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('file:///home/user/pm2-slack') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('file://./pm2-slack') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('file:///home/user/pm2-slack/') === 'pm2-slack');
      assert(Utility.getCanonicModuleName('http-server') === 'http-server');
      assert(Utility.getCanonicModuleName('http://registry.com:12/modules/my-module?test=true') === 'my-module');
      assert(Utility.getCanonicModuleName('http://registry.com:12/modules/http-my-module?test=true') === 'http-my-module');
    });
  });

});
