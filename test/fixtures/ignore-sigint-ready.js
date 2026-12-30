// Ignores SIGINT/SIGTERM so PM2 must escalate to SIGKILL, then signals that
// its handlers are installed (wait_ready) so tests can restart safely.
process.on('SIGINT', function() {});
process.on('SIGTERM', function() {});

setInterval(function() {}, 1000);

if (process.send)
  process.send('ready');
