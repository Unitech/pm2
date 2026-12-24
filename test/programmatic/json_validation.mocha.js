
var should = require('should');
var Config = require('../../lib/tools/Config');
var Schema = require('../../lib/API/schema.json');

// Change to current folder
process.chdir(__dirname);

describe('JSON validation tests', function() {
  it('should fail when passing wrong json', function() {
    var ret = Config.validateJSON({
      "exec_interpreter"   : "node",
      "exec_mode"          : "clusasdter_mode",
      "instances"          : "max",
      "log_date_format"    : "YYYY-MM-DD HH:mm Z",
      "max_memory_restart" : "160",
      "merge_logs"         : true,
      "name"               : "hapi_playground",
      "script"             : "chidld.js",
      "cwd"                : "examadsples",
      "node_args"          : "--harmoasdny",
      "ignore_watch"        : ["[\\/\\\\]\\./", "log"],
      "watch"              : "true"
    });

    /**
     * Error about instances to not be an integer
     * Error about watch to not be a boolean
     */
    ret.errors.length.should.eql(2);
  });

  it('should succeed while passing right json', function() {
    var ret = Config.validateJSON({
      "exec_interpreter"   : "node",
      "exec_mode"          : "cluster_mode",
      "instances"          : 0,
      "log_date_format"    : "YYYY-MM-DD HH:mm Z",
      "max_memory_restart" : "160",
      "merge_logs"         : true,
      "error_file"         : "err.file",
      "out_file"           : "out.file",
      "pid_file"           : "pid.file",
      "log_file"           : "my-merged-log-file.log",
      "name"               : "hapi_playground",
      "script"             : "child.js",
      "cwd"                : "examples",
      "node_args"          : "--harmony",
      "max_memory_restart" : "10M",
      "ignore_watch"        : ["[\\/\\\\]\\./", "log"],
      "watch"              : true,
      "node_args"          : ["hey","hay"],
      "env"                : {}
    });

    ret.errors.length.should.eql(0);
  });

  it('should set default values if some attributes not defined', function(done) {
    var default_values = Object.keys(Schema).filter(function(attr) {
      if (Schema[attr].default) return Schema[attr].default;
      return false;
    });

    var ret = Config.validateJSON({
      script : 'test.js',
      name   : 'toto'
    });

    // Returned array should contain also default values
    Object.keys(ret.config).should.containDeep(default_values);
    done();
  });

  it('should keep false and 0 set in snake_case', function() {
    var conf = Config.validateJSON({
      script          : 'test.js',
      merge_logs      : false,
      max_restarts    : 0,
      kill_retry_time : 0
    }).config;

    conf.merge_logs.should.eql(false);
    conf.max_restarts.should.eql(0);
    conf.kill_retry_time.should.eql(0);
  });

  it('should ignore false, 0 and NaN for an option that does not accept them', function() {
    var ret = Config.validateJSON({
      script             : 'test.js',
      cron_restart       : false,
      ignore_watch       : false,
      max_memory_restart : false,
      out_file           : false,
      node_args          : false,
      min_uptime         : 0,
      max_restarts       : NaN
    });

    ret.errors.should.eql([]);
    ret.config.should.eql(Config.validateJSON({ script: 'test.js' }).config);
  });

  it('should read an alias when the option itself is not set', function() {
    Config.validateJSON({ mergeLogs: false }).config.merge_logs.should.eql(false);
    Config.validateJSON({ merge_logs: null, combine_logs: true }).config.merge_logs.should.eql(true);
    Config.validateJSON({ out_file: '', output: 'out.log' }).config.out_file.should.eql('out.log');
  });

});
