process.on('SIGINT', function() {});
process.on('SIGTERM', function() {});

setInterval(function() {}, 1000);

if (process.send)
  process.send('ready');
