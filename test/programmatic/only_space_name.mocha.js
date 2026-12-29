var assert = require('assert');
var fs = require('fs');
var path = require('path');
var spawnSync = require('child_process').spawnSync;

describe('ecosystem --only selection', function() {
  this.timeout(30000);
  var root = path.resolve(__dirname, '../..');
  var tmp;
  var env;
  var ecosystem;

  function pm2(args) {
    var result = spawnSync(process.execPath, [path.join(root, 'bin/pm2')].concat(args), {
      env: env,
      encoding: 'utf8',
      timeout: 20000
    });
    assert.ifError(result.error);
    assert.strictEqual(result.status, 0, result.stdout + result.stderr);
    return result.stdout;
  }

  before(function() {
    tmp = fs.mkdtempSync(path.join(root, 'node_modules/.pm2-only-'));
    env = Object.assign({}, process.env, { PM2_HOME: path.join(tmp, 'home') });
    ecosystem = path.join(tmp, 'ecosystem.json');
    fs.writeFileSync(ecosystem, JSON.stringify({ apps: [
      'Ramesh', 'Venkatesh', 'Ramesh Venkatesh', 'echo'
    ].map(function(name) {
      return { name: name, script: path.join(root, 'test/fixtures/echo.js') };
    }) }));
  });

  afterEach(function() { pm2(['delete', 'all']); });
  after(function() {
    pm2(['kill']);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  function selects(only, names) {
    pm2(['start', ecosystem, '--only', only]);
    var list = JSON.parse(pm2(['jlist']));
    assert.deepStrictEqual(list.map(function(app) { return app.name; }).sort(), names.sort());
  }

  it('selects a complete name containing spaces', function() {
    selects('Ramesh Venkatesh', ['Ramesh Venkatesh']);
  });

  it('selects comma-separated names and trims separators', function() {
    selects(' Ramesh Venkatesh , echo ', ['Ramesh Venkatesh', 'echo']);
  });

  it('preserves space-separated selections without a matching complete name', function() {
    selects('Ramesh echo', ['Ramesh', 'echo']);
  });

  it('preserves comma-separated selections', function() {
    selects('Ramesh,,echo', ['Ramesh', 'echo']);
  });
});
