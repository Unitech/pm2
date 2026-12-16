
/**
 * Repeats a string.
 *
 * @param {String} char(s)
 * @param {Number} number of times
 * @return {String} repeated string
 */

exports.repeat = function (str, times) {
  return Array(times + 1).join(str)
}

/**
 * Truncates a string
 *
 * @api public
 */

exports.truncate = function (str, length, chr) {
  chr = chr || '…'
  str = '' + (str != null ? str : '')

  if (exports.strlen(str) < length)
    return str

  var target = Math.max(0, length - exports.strlen(chr))
  var out = ''
  var visible = 0
  var index = 0
  var hasAnsi = false
  var osc8Open = false
  var re = new RegExp(ANSI_ESCAPE.source, 'g')
  var match

  while ((match = re.exec(str)) !== null) {
    var text = str.slice(index, match.index)
    for (var i = 0; i < text.length && visible < target; i++) {
      out += text[i]
      visible++
    }
    if (visible < target) {
      var state = osc8State(match[0])
      if (state === 'open')
        osc8Open = true
      else if (state === 'close')
        osc8Open = false
      out += match[0]
      hasAnsi = true
    } else {
      break
    }
    index = re.lastIndex
  }

  if (visible < target) {
    var rest = str.slice(index)
    for (var j = 0; j < rest.length && visible < target; j++) {
      out += rest[j]
      visible++
    }
  }

  // close hyperlinks and styles opened before the cut so they do not leak into
  // the next column
  if (osc8Open)
    out += '\u001b]8;;\u001b\\'
  if (hasAnsi)
    out += '\u001b[0m'

  return out + chr
}

/**
 * Copies and merges options with defaults.
 *
 * @param {Object} defaults
 * @param {Object} supplied options
 * @return {Object} new (merged) object
 */

function options (defaults, opts) {
  for (var p in opts) {
    // an own __proto__ key (JSON.parse) would recurse into Object.prototype
    if (p === '__proto__' || p === 'constructor' || p === 'prototype') {
      continue
    }
    if (opts[p] && opts[p].constructor && opts[p].constructor === Object) {
      defaults[p] = defaults[p] || {}
      options(defaults[p], opts[p])
    } else {
      defaults[p] = opts[p]
    }
  }

  return defaults
};
exports.options = options

//
// For consideration of terminal "color" programs like colors.js,
// which can add ANSI escape color codes to strings,
// we destyle the ANSI color escape codes for padding calculations.
//
// see: http://en.wikipedia.org/wiki/ANSI_escape_code
//
// ANSI escape sequences (CSI/SGR, OSC and simple escapes) are not visible
// terminal characters and must not count towards column width.
var ANSI_ESCAPE = /(?:\u001b\[[0-?]*[ -\/]*[@-~]|\u009b[0-?]*[ -\/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-_])/g

function stripAnsi (str) {
  return ('' + (str != null ? str : '')).replace(ANSI_ESCAPE, '')
}

// OSC 8 hyperlink: ESC ] 8 ; params ; URI (BEL | ST). An empty URI closes it.
function osc8State (seq) {
  var parts = /^\u001b\]8;[^;]*;(.*?)(?:\u0007|\u001b\\)$/.exec(seq)
  if (!parts) return null
  return parts[1].length ? 'open' : 'close'
}

exports.strlen = function (str) {
  var stripped = stripAnsi(str)
  var split = stripped.split('\n')
  return split.reduce(function (memo, s) { return (s.length > memo) ? s.length : memo }, 0)
}
