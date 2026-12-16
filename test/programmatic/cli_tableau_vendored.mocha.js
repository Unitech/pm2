/**
 * modules/cli-tableau: vendored cli-tableau 2.0.1 with ansis and a prototype
 * pollution guard. Differential tests against upstream cli-tableau 2.0.1
 * (devDependency, test reference only: the guards below make sure pm2 code
 * never requires it).
 */

var should = require('should');
var fs     = require('fs');
var path   = require('path');

var ROOT = path.join(__dirname, '../..');
var VENDORED_DIR = path.join(ROOT, 'modules/cli-tableau');
var UPSTREAM_VERSION = '2.0.1';

var Table = require('../../modules/cli-tableau');
var utils = require('../../modules/cli-tableau/utils');
var Upstream = require('cli-tableau');
var UPSTREAM_DIR = path.dirname(require.resolve('cli-tableau/package.json'));

var ansis = require('ansis');

// chalk and ansis close nested styles differently: compare what is printed
function strip(str) {
  return str.replace(/\u001b\[[0-9;]*m/g, '');
}

function render(Ctor, scenario) {
  var table = new Ctor(scenario.options());
  scenario.rows().forEach(function(row) { table.push(row); });
  return table.toString();
}

// options mirror the pm2 call sites (lib/API/UX, lib/API/pm2-plus)
var PM2_STYLE = function() { return { 'padding-left' : 1, head : ['cyan', 'bold'], compact : true }; };

var SCENARIOS = [{
  title: 'pm2 ls: head, colWidths, compact, truncation, styled cells',
  options: function() { return { head: ['id', 'name', 'status'], colWidths: [5, 12, 10], style: PM2_STYLE() }; },
  rows: function() {
    return [
      [ansis.bold.cyan('0'), 'a-very-long-application-name', ansis.green.bold('online')],
      ['1', 'api', ansis.red.bold('stopped')]
    ];
  }
}, {
  title: 'pm2 describe: vertical table',
  options: function() { return { style: PM2_STYLE() }; },
  rows: function() {
    return [{ status: ansis.green.bold('online') }, { name: 'api' }, { 'script args': 'N/A' }];
  }
}, {
  title: 'cross table',
  options: function() { return { head: ['', 'cpu', 'mem'] }; },
  rows: function() { return [{ api: ['1%', '40mb'] }, { web: ['0%', '12mb'] }]; }
}, {
  title: 'defaults (red head, gray border)',
  options: function() { return { head: ['a', 'b'] }; },
  rows: function() { return [['1', '2'], ['three', 4], [null, undefined]]; }
}, {
  title: 'aligns, padding, multiline and text objects',
  options: function() {
    return {
      head: ['left', 'middle', 'right'],
      colAligns: ['left', 'middle', 'right'],
      style: { 'padding-left': 2, 'padding-right': 2 }
    };
  },
  rows: function() { return [['x', 'line1\nline2', { text: 'obj' }], ['long cell value', 'y', 'z']]; }
}, {
  title: 'borders false',
  options: function() { return { borders: false, head: ['a', 'b'] }; },
  rows: function() { return [['1', '2']]; }
}, {
  title: 'custom chars',
  options: function() { return { chars: { 'mid': '', 'left-mid': '', 'mid-mid': '', 'right-mid': '' }, head: ['a'] }; },
  rows: function() { return [['1'], ['2']]; }
}, {
  title: 'empty table',
  options: function() { return {}; },
  rows: function() { return []; }
}];

// one key per way an own key can reach Object.prototype through options()
var POLLUTIONS = [
  '{"__proto__":{"polluted":"yes"}}',
  '{"constructor":{"prototype":{"polluted":"yes"}}}',
  '{"style":{"__proto__":{"polluted":"yes"}}}',
  '{"chars":{"__proto__":{"polluted":"yes"}}}'
];

function listFiles(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function(entry) {
    var full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'test') return;
      return listFiles(full, out);
    }
    if (/\.(c|m)?js$/.test(entry.name)) out.push(full);
  });
  return out;
}

describe('Vendored cli-tableau', function() {

  describe('prototype pollution', function() {
    afterEach(function() {
      delete Object.prototype.polluted;
    });

    POLLUTIONS.forEach(function(json) {
      it('ignores ' + json, function() {
        var table = new Table(JSON.parse(json));
        table.push(['a']);
        table.toString();
        should(({}).polluted).be.undefined();
      });
    });

    it('still merges nested options', function() {
      var table = new Table(JSON.parse('{"style":{"head":["cyan"],"compact":true}}'));
      table.options.style.head.should.eql(['cyan']);
      table.options.style.compact.should.be.true();
      table.options.style.border.should.eql(['gray']);
    });
  });

  describe('differential rendering vs upstream cli-tableau ' + UPSTREAM_VERSION, function() {
    SCENARIOS.forEach(function(scenario) {
      it(scenario.title, function() {
        strip(render(Table, scenario)).should.equal(strip(render(Upstream, scenario)));
      });
    });
  });

  describe('ANSI-aware truncation', function() {
    var ESC = '\u001b';
    var RESET = ESC + '[0m';
    var RED_BOLD = ESC + '[1m' + ESC + '[31m';
    var CYAN_BOLD = ESC + '[1m' + ESC + '[36m';
    var BOLD = ESC + '[1m';

    it('truncates colored cells on visible width and closes styles', function() {
      var truncated = utils.truncate(RED_BOLD + 'waiting restart' + RESET, 9);
      utils.strlen(truncated).should.eql(9);
      strip(truncated).should.eql('waiting …');
      truncated.indexOf(RESET).should.not.eql(-1);
    });

    it('closes OSC 8 hyperlinks cut by truncation', function() {
      var open = ESC + ']8;;https://example.com' + ESC + '\\';
      var close = ESC + ']8;;' + ESC + '\\';
      var truncated = utils.truncate(open + 'abcdefghij' + close, 5);
      utils.strlen(truncated).should.eql(5);
      truncated.indexOf(open).should.not.eql(-1);
      truncated.indexOf(close).should.be.above(truncated.indexOf(open));
      truncated.indexOf(close).should.be.below(truncated.indexOf('…'));
    });

    it('keeps colored rows aligned when a cell reaches the column width', function() {
      var table = new Table({
        head: ['id', 'name', 'status', 'user'],
        colWidths: [5, 12, 11, 10],
        style: PM2_STYLE()
      });
      table.push([
        CYAN_BOLD + '0' + RESET,
        'app',
        RED_BOLD + 'one-launch-status' + RESET,
        BOLD + 'a-very-long-username' + RESET
      ]);
      var lines = strip(table.toString()).split('\n');
      var expectedColumns = lines[1].split('│').length;
      lines.forEach(function(line) {
        if (line.indexOf('│') !== -1)
          line.split('│').length.should.eql(expectedColumns);
        line.length.should.eql(lines[0].length);
      });
    });
  });

  describe('guards', function() {
    // require(), require.resolve(), import() and static import of cli-tableau/chalk (or subpaths)
    var VENDORED_REQUIRE = /(require(\.resolve)?|import)\(\s*['"](cli-tableau|chalk)(\/[^'"]*)?['"]|from\s+['"](cli-tableau|chalk)(\/[^'"]*)?['"]/;

    it('pm2 code never requires cli-tableau or chalk from node_modules', function() {
      var files = listFiles(path.join(ROOT, 'lib'), [])
        .concat(listFiles(path.join(ROOT, 'modules'), []))
        .concat(fs.readdirSync(path.join(ROOT, 'bin')).map(function(f) { return path.join(ROOT, 'bin', f); }))
        .concat([path.join(ROOT, 'index.js'), path.join(ROOT, 'constants.js'), path.join(ROOT, 'paths.js')]);
      files.length.should.be.above(50);
      var offenders = files.filter(function(file) {
        return VENDORED_REQUIRE.test(fs.readFileSync(file, 'utf8'));
      }).map(function(file) { return path.relative(ROOT, file); });
      offenders.should.eql([]);
    });

    it('package.json: cli-tableau only as devDependency, no chalk', function() {
      var pkg = require('../../package.json');
      should(pkg.dependencies['cli-tableau']).be.undefined();
      should(pkg.dependencies.chalk).be.undefined();
      pkg.devDependencies['cli-tableau'].should.equal(UPSTREAM_VERSION);
      require(path.join(UPSTREAM_DIR, 'package.json')).version.should.equal(UPSTREAM_VERSION);
    });

    it('LICENSE is byte-identical', function() {
      fs.readFileSync(path.join(VENDORED_DIR, 'LICENSE'))
        .equals(fs.readFileSync(path.join(UPSTREAM_DIR, 'LICENSE'))).should.be.true();
    });

    it('index.js and utils.js are upstream plus the documented patch only', function() {
      // file: [vendored, upstream] hunks, see modules/cli-tableau/VENDORED.md
      var PATCHES = {
        'index.js': [
          ["var colors = require('ansis')", "var colors = require('chalk')"],
          ["border: ['gray'],", "border: ['grey'],"]
        ],
        'utils.js': [
          ["    // an own __proto__ key (JSON.parse) would recurse into Object.prototype\n" +
           "    if (p === '__proto__' || p === 'constructor' || p === 'prototype') {\n" +
           "      continue\n" +
           "    }\n", ''],
          ["  var index = 0\n" +
           "  var hasAnsi = false\n" +
           "  var osc8Open = false\n" +
           "  var re = new RegExp(ANSI_ESCAPE.source, 'g')\n" +
           "  var match\n" +
           "\n" +
           "  while ((match = re.exec(str)) !== null) {\n" +
           "    var text = str.slice(index, match.index)\n" +
           "    for (var i = 0; i < text.length && visible < target; i++) {\n" +
           "      out += text[i]\n" +
           "      visible++\n" +
           "    }\n" +
           "    if (visible < target) {\n" +
           "      var state = osc8State(match[0])\n" +
           "      if (state === 'open')\n" +
           "        osc8Open = true\n" +
           "      else if (state === 'close')\n" +
           "        osc8Open = false\n" +
           "      out += match[0]\n" +
           "      hasAnsi = true\n" +
           "    } else {\n" +
           "      break\n" +
           "    }\n" +
           "    index = re.lastIndex\n" +
           "  }\n",
           "  var index = 0\n" +
           "  var hasAnsi = false\n" +
           "  var re = new RegExp(ANSI_ESCAPE.source, 'g')\n" +
           "  var match\n" +
           "\n" +
           "  while ((match = re.exec(str)) !== null) {\n" +
           "    var text = str.slice(index, match.index)\n" +
           "    for (var i = 0; i < text.length && visible < target; i++) {\n" +
           "      out += text[i]\n" +
           "      visible++\n" +
           "    }\n" +
           "    if (visible < target) {\n" +
           "      out += match[0]\n" +
           "      hasAnsi = true\n" +
           "    } else {\n" +
           "      break\n" +
           "    }\n" +
           "    index = re.lastIndex\n" +
           "  }\n"],
          ["  // close hyperlinks and styles opened before the cut so they do not leak into\n" +
           "  // the next column\n" +
           "  if (osc8Open)\n" +
           "    out += '\\u001b]8;;\\u001b\\\\'\n" +
           "  if (hasAnsi)\n" +
           "    out += '\\u001b[0m'\n",
           "  // close styles opened before the cut so color does not leak into the next column\n" +
           "  if (hasAnsi)\n" +
           "    out += '\\u001b[0m'\n"],
          ["\n// OSC 8 hyperlink: ESC ] 8 ; params ; URI (BEL | ST). An empty URI closes it.\n" +
           "function osc8State (seq) {\n" +
           "  var parts = /^\\u001b\\]8;[^;]*;(.*?)(?:\\u0007|\\u001b\\\\)$/.exec(seq)\n" +
           "  if (!parts) return null\n" +
           "  return parts[1].length ? 'open' : 'close'\n" +
           "}\n",
           ""],
          ["exports.truncate = function (str, length, chr) {\n" +
           "  chr = chr || '…'\n" +
           "  str = '' + (str != null ? str : '')\n" +
           "\n" +
           "  if (exports.strlen(str) < length)\n" +
           "    return str\n" +
           "\n" +
           "  var target = Math.max(0, length - exports.strlen(chr))\n" +
           "  var out = ''\n" +
           "  var visible = 0\n" +
           "  var index = 0\n" +
           "  var hasAnsi = false\n" +
           "  var re = new RegExp(ANSI_ESCAPE.source, 'g')\n" +
           "  var match\n" +
           "\n" +
           "  while ((match = re.exec(str)) !== null) {\n" +
           "    var text = str.slice(index, match.index)\n" +
           "    for (var i = 0; i < text.length && visible < target; i++) {\n" +
           "      out += text[i]\n" +
           "      visible++\n" +
           "    }\n" +
           "    if (visible < target) {\n" +
           "      out += match[0]\n" +
           "      hasAnsi = true\n" +
           "    } else {\n" +
           "      break\n" +
           "    }\n" +
           "    index = re.lastIndex\n" +
           "  }\n" +
           "\n" +
           "  if (visible < target) {\n" +
           "    var rest = str.slice(index)\n" +
           "    for (var j = 0; j < rest.length && visible < target; j++) {\n" +
           "      out += rest[j]\n" +
           "      visible++\n" +
           "    }\n" +
           "  }\n" +
           "\n" +
           "  // close styles opened before the cut so color does not leak into the next column\n" +
           "  if (hasAnsi)\n" +
           "    out += '\\u001b[0m'\n" +
           "\n" +
           "  return out + chr\n" +
           "}\n",
           "exports.truncate = function (str, length, chr) {\n" +
           "  chr = chr || '…'\n" +
           "  return str.length >= length ? str.substr(0, length - chr.length) + chr : str\n" +
           "}\n"],
          ["// ANSI escape sequences (CSI/SGR, OSC and simple escapes) are not visible\n" +
           "// terminal characters and must not count towards column width.\n" +
           "var ANSI_ESCAPE = /(?:\\u001b\\[[0-?]*[ -\\/]*[@-~]|\\u009b[0-?]*[ -\\/]*[@-~]|\\u001b\\][^\\u0007\\u001b]*(?:\\u0007|\\u001b\\\\)|\\u001b[@-_])/g\n" +
           "\n" +
           "function stripAnsi (str) {\n" +
           "  return ('' + (str != null ? str : '')).replace(ANSI_ESCAPE, '')\n" +
           "}\n" +
           "\n" +
           "exports.strlen = function (str) {\n" +
           "  var stripped = stripAnsi(str)\n" +
           "  var split = stripped.split('\\n')\n" +
           "  return split.reduce(function (memo, s) { return (s.length > memo) ? s.length : memo }, 0)\n" +
           "}\n",
           "exports.strlen = function (str) {\n" +
           "  var code = /\\u001b\\[(?:\\d*;){0,5}\\d*m/g\n" +
           "  var stripped = ('' + (str != null ? str : '')).replace(code, '')\n" +
           "  var split = stripped.split('\\n')\n" +
           "  return split.reduce(function (memo, s) { return (s.length > memo) ? s.length : memo }, 0)\n" +
           "}\n"]
        ]
      };
      Object.keys(PATCHES).forEach(function(file) {
        var src = fs.readFileSync(path.join(VENDORED_DIR, file), 'utf8');
        PATCHES[file].forEach(function(hunk) {
          src.split(hunk[0]).length.should.equal(2, hunk[0]);
          src = src.replace(hunk[0], hunk[1]);
        });
        src.should.equal(fs.readFileSync(path.join(UPSTREAM_DIR, 'lib', file), 'utf8'), file);
      });
    });

    it('has no package.json (SBOM scanners would report cli-tableau)', function() {
      fs.existsSync(path.join(VENDORED_DIR, 'package.json')).should.be.false();
    });
  });
});
