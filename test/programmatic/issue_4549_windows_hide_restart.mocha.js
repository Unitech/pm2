const assert = require('assert');
const API = require('../..').custom;

describe('restart keeps the saved windowsHide setting (issue #4549)', function() {
  it('does not add the schema default windowsHide to restart options', function() {
    const conf = API.prototype._handleAttributeUpdate.call({}, {
      rawArgs: ['node', 'pm2', 'restart', 'sync'],
      updateEnv: false
    });
    assert.strictEqual('windowsHide' in conf, false);
  });

  it('keeps an explicit windowsHide value', function() {
    const conf = API.prototype._handleAttributeUpdate.call({}, {
      rawArgs: ['node', 'pm2', 'restart', 'sync'],
      windowsHide: true
    });
    assert.strictEqual(conf.windowsHide, true);
  });
});
