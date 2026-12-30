/**
 * Issue #6113 - the God daemon grows without bound when a pub.sock
 * subscriber stops reading (pm2 logs suspended with Ctrl+Z, dead ssh
 * session, agent...). The peer stays writable, so every log event is queued
 * in its socket buffer until the daemon runs out of memory.
 *
 * The daemon must drop such a subscriber once PUB_MAX_PENDING_BYTES is
 * reached, while a subscriber that keeps reading still receives events.
 */

// read by the daemon when it starts
process.env.PM2_PUB_MAX_PENDING_BYTES = '131072';

var fs     = require('fs');
var path   = require('path');
var should = require('should');
var PM2    = require('../..');
var cst    = require('../../constants.js');

process.chdir(__dirname);

var FLOOD_SCRIPT = path.resolve(__dirname, '../fixtures/log_flood.js');

function readLogSince(offset) {
  try {
    var text = fs.readFileSync(cst.PM2_LOG_FILE_PATH, 'utf8');
    return text.slice(offset > text.length ? 0 : offset);
  } catch(e) {
    return '';
  }
}

function waitFor(pred, ms, cb) {
  var start = Date.now();
  (function tick() {
    if (pred()) return cb(null);
    if (Date.now() - start > ms) return cb(new Error('timeout'));
    setTimeout(tick, 50);
  })();
}

describe('#6113 bus subscribers that stop reading are dropped', function() {
  this.timeout(30000);

  var driver = new PM2.custom();
  var stuckClient = new PM2.custom();
  var okClient = new PM2.custom();
  var stuckRaw = null;
  var okBus = null;
  var okLogs = 0;
  var logOffset = 0;

  before(function(done) {
    driver.connect(function(err) {
      if (err) return done(err);
      driver.delete('all', function() {
        logOffset = fs.existsSync(cst.PM2_LOG_FILE_PATH) ? fs.statSync(cst.PM2_LOG_FILE_PATH).size : 0;

        okClient.connect(function(err) {
          if (err) return done(err);
          okClient.launchBus(function(err, bus) {
            if (err) return done(err);
            okBus = bus;
            okBus.on('log:out', function() { okLogs++; });

            stuckClient.connect(function(err) {
              if (err) return done(err);
              stuckClient.launchBus(function(err, bus, socket) {
                if (err) return done(err);
                // the raw net.Socket behind the sub-emitter socket
                stuckRaw = socket.socks[0];
                stuckRaw.should.be.ok();
                stuckRaw.pause();
                done();
              });
            });
          });
        });
      });
    });
  });

  after(function(done) {
    driver.delete('all', function() {
      stuckClient.disconnect(function() {
        okClient.disconnect(function() {
          driver.disconnect(function() {
            PM2.kill(function() { done(); });
          });
        });
      });
    });
  });

  it('drops the stuck subscriber and keeps serving the reading one', function(done) {
    var closed = false;
    stuckRaw.once('close', function() { closed = true; });

    PM2.start({
      script     : FLOOD_SCRIPT,
      name       : 'flood-bus',
      out_file   : 'NULL',
      error_file : 'NULL'
    }, function(err) {
      if (err) return done(err);

      waitFor(function() {
        return /Bus subscriber is not reading/.test(readLogSince(logOffset));
      }, 15000, function(err) {
        if (err) return done(err);

        okLogs.should.be.above(0, 'the reading subscriber should get logs');

        // the reading subscriber still receives logs after the drop
        var beforeDrop = okLogs;
        waitFor(function() { return okLogs > beforeDrop; }, 5000, function(err) {
          if (err) return done(err);

          // RPC is still served by the daemon
          driver.list(function(err, list) {
            if (err) return done(err);
            list.should.be.an.Array();

            // the peer that stopped reading was really disconnected
            if (!stuckRaw.destroyed) stuckRaw.resume();
            waitFor(function() {
              return closed || stuckRaw.destroyed;
            }, 3000, function(err) {
              done(err || undefined);
            });
          });
        });
      });
    });
  });
});
