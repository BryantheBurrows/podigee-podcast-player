import _ from 'lodash';
import Utils from './utils.js';

class DeeplinkParser {
  constructor(location) {
    const timecode = this._parseLocation(location);
    [this.startTime, this.endTime] = Array.from(this.parseTimes(timecode));
  }

  parseTimes(timecode) {
    if (timecode == null) { return [0]; }
    if (timecode.split(',').length > 2) { return [0]; }

    const codes = timecode.split(',').map(function(code) {
      if (code === '') { return 0; }
      if (code.match(':')) {
        return Utils.hhmmssToSeconds(code);
      } else {
        return parseInt(code, 10);
      }
    });

    if (codes[0] > codes[1]) { return [0]; }

    return codes;
  }

  // private

  _parseLocation(location) {
    if (!location) { return null; }
    const hash = location.slice(1).split('&');
    const timeHash = _(hash).find(h => _(h).startsWith('t'));

    if (timeHash) {
      return timeHash.split('=')[1];
    }
  }
}

export default DeeplinkParser;
