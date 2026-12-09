import _ from 'lodash';

class AudioFile {
  static initClass() {
    this.formatMapping = {
      m4a: 'audio/mp4',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg; codecs="vorbis"',
      opus: 'audio/ogg; codecs="opus"',
    };
  
    this.reverseFormatMapping = _.invert(this.formatMapping);
  }

  constructor(format, uri, media) {
    this.uri = uri;
    this.media = media;
    this.format = format;
    this.findOutIfPlayable();
  }

  findOutIfPlayable() {
    return this.playable = this.uri ?
      this.media.canPlayType(this.fileFormat())
    :
      '';
  }

  fileFormat() {
    return AudioFile.formatMapping[this.format];
  }
}
AudioFile.initClass();

export default AudioFile;
