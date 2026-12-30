/**
 * High volume stdout, used to fill the buffers of bus subscribers.
 */
var payload = Buffer.alloc(64 * 1024, 'x').toString() + '\n';

setInterval(function() {
  process.stdout.write(payload);
}, 20);

process.on('message', function(msg) {
  if (msg === 'shutdown')
    process.exit(0);
});
