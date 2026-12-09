class Utils {
  static locationToOptions(location) {
    const options = {};
    let string = window.location.search.replace(/^\?/, '');
    const split = string.split('&');

    const processValue = value => {
      value = decodeURIComponent(value);
      if (value === 'true') { value = true; }
      if (value === 'false') { value = false; }
      return value;
    };

    for (string of Array.from(split)) {
      var [key, value] = Array.from(string.split('='));
      options[key] = processValue(value);
    }

    return options;
  }

  // used to determine the width of bars for
  // current playtime and loaded data indicator
  static secondsToHHMMSS(seconds) {
    if (typeof seconds !== 'number') { return; }
    let hours   = Math.floor(seconds / 3600);
    let minutes = Math.floor((seconds - (hours * 3600)) / 60);
    seconds = Math.floor(seconds - (hours * 3600) - (minutes * 60));

    seconds = seconds.toFixed(0);

    hours = this.padNumber(hours);
    minutes = this.padNumber(minutes);
    seconds = this.padNumber(seconds);

    return `${hours}:${minutes}:${seconds}`;
  }

  static hhmmssToSeconds(string) {
    let result;
    const parts = string.split(':');
    const seconds = parseInt(parts[2], 10);
    const minutes = parseInt(parts[1], 10);
    const hours = parseInt(parts[0], 10);
    return result = seconds + (minutes * 60) + (hours * 60 * 60);
  }

  static padNumber(number, length) {
    if (length == null) { length = 2; }
    number = number.toString();
    while (number.length < length) {
      number = `0${number}`;
    }

    return number;
  }

  static calculateCursorPosition(event, elem) {
    let pageX;
    if ((event.originalEvent.changedTouches != null ? event.originalEvent.changedTouches.length : undefined)) {
      ({
        pageX
      } = event.originalEvent.changedTouches[0]);
    } else {
      ({
        pageX
      } = event);
    }

    return pageX - elem.getBoundingClientRect().left;
  }

  // check if the player is embedded on the same URL as the parameter
  static onSameUrl(url) {
    return document.referrer.replace(/\/$/, '') === url;
  }

  static isIE9() {
    try {
      const isIE = navigator.appVersion.indexOf("MSIE") !== -1;
      if (!isIE) { return false; }
      const version = parseFloat(navigator.appVersion.split("MSIE")[1]);
      if (version > 9) { return false; }
      return true;
    } catch (error) {
      return true;
    }
  }

  static isLteIE11() {
    try {
      return navigator.appVersion.indexOf("Trident/7.0") !== -1;
    } catch (error) {
      return true;
    }
  }

  // check if Safari 10 or below is used
  static isLteSafari10() {
    try {
      const isSafari = navigator.appVersion.indexOf('Safari') !== -1;
      if (!isSafari) { return false; }
      const version = parseInt(navigator.appVersion.match(/Version\/(\d{1,2})\.\d/)[1], 10);
      if (version <= 10) { return true; }
      return false;
    } catch (error) {
      return false;
    }
  }

  static scaleImage(url, size) {
    if (url === null) { return url; }
    if (url === undefined) { return url; }
    if (!url.match(/images\.podigee\.com/)) { return url; }

    return url.replace(/\/\d+x,/, `/${size}x,`);
  }
}

export default Utils;
