import $ from 'jquery';
import _ from 'lodash';
import rivets from 'rivets';
import { WebVTT } from 'vtt.js';
import Extension from '../extension.js';
import Utils from '../utils.js';
import TranscriptLine from './transcript/line.js';
import Search from './transcript/search.js';

window.WebVTT = WebVTT;

class Transcript extends Extension {
  static initClass() {
    this.extension = {
      name: 'Transcript',
      type: 'panel'
    };
  
    this.prototype.defaultOptions =
      {showOnStart: false};
  
    this.prototype.currentSearchResultIndex = 0;
  }

  constructor(app) {
    super(app);
    this.load = this.load.bind(this);
    this.processTranscript = this.processTranscript.bind(this);
    this.parseTimScript = this.parseTimScript.bind(this);
    this.parseWebVTT = this.parseWebVTT.bind(this);
    this.bindEvents = this.bindEvents.bind(this);
    this.activateLine = this.activateLine.bind(this);
    this.deactivateAll = this.deactivateAll.bind(this);
    this.setActiveLine = this.setActiveLine.bind(this);
    this.renderPanel = this.renderPanel.bind(this);
    this.options = _.extend(this.defaultOptions, this.app.extensionOptions.Transcript);

    if (this.options.disabled) { return; }
    if (!this.app.episode) { return; }
    if (!this.app.episode.transcript) { return; }

    this.data =
      {transcript: ""};

    this.transcript = this.app.episode.transcript;

    this.search = new Search(this.app);

    this.load().done(() => {
      this.renderPanel();
      this.renderButton();

      this.app.theme.addExtension(this);
      return this.bindEvents();
    });
  }

  transcriptFileFormat() {
    return _.last(this.transcript.split('.'));
  }

  load() {
    const promise = this.app.externalData.get(this.transcript);
    return promise.done(transcript => {
      return this.processTranscript(transcript);
    });
  }

  processTranscript(rawTranscript) {
    const parsedTranscript = this.transcriptFileFormat() === 'vtt' ?
      this.parseWebVTT(rawTranscript)
    : this.transcriptFileFormat() === 'srt' ?
      this.parseSrt(rawTranscript)
    : this.transcriptFileFormat() === 'json' ?
      this.parseJson(rawTranscript)
    :
      this.parseTimScript(rawTranscript);

    return this.data.transcript = parsedTranscript.join('');
  }

  parseTimScript(raw) {
    const splitLines = raw.split("\n");
    return splitLines.map(line => {
      if (line === "") { return; }
      const meta = line.match(/^\[(.*) (.*)\]/);
      const text = line.match(/\] (.*)/);
      const time = meta[1];

      const data = {
        time: time.split('.')[0],
        timestamp: Utils.hhmmssToSeconds(time),
        speaker: meta[2],
        text: (text ? text[1] : undefined)
      };

      return this.renderLine(data);
    });
  }

  parseSrt(raw) {
    const splitBy = (raw.search("\n\r\n") > -1) ? "\n\r\n" : "\n\n";
    const segments = raw.split(splitBy);

    return segments.map(segment => {
      const parts = segment.split("\n");
      if (parts.length < 3) { return ""; }

      const times = parts[1].split(' --> ');

      const data = {
        id: parseInt(parts[0], 10),
        time: times[0].split(',')[0],
        timestamp: Utils.hhmmssToSeconds(times[0]),
        text: parts.slice(2).join("\n")
      };

      return this.renderLine(data);
    });
  }

  parseWebVTT(raw) {
    const cues = [];
    const parser = new WebVTT.Parser(window, WebVTT.StringDecoder());
    parser.oncue = cue => cues.push(cue);
    parser.parse(raw);
    parser.flush();

    const track = this.app.player.media.addTextTrack('captions', 'Transcript');
    track.mode = 'showing';

    return cues.map(cue => {
      if (!window.navigator.appVersion.match(/Trident/)) {
        track.addCue(cue);
      }
      const startTime = Math.round(cue.startTime);
      const cueHTML = cue.getCueAsHTML().firstChild;
      const data = {
        time: Utils.secondsToHHMMSS(startTime),
        timestamp: startTime.toString(),
        speaker: cueHTML.title,
        text: cueHTML.textContent
      };
      return this.renderLine(data);
    });
  }

  parseJson(raw) {
    return raw.transcription.map(segment => {
      const data = {
        time: Utils.secondsToHHMMSS(segment.start),
        timestamp: (segment.start != null ? segment.start.toString() : undefined),
        speaker: segment.speaker,
        text: segment.text
      };
      return this.renderLine(data);
    });
  }

  renderLine(data) {
    const tl = new TranscriptLine(data);
    this.search.addLine(tl);
    return tl.render().prop('outerHTML');
  }
  bindEvents() {
    $(this.app.player.media).on('timeupdate', this.setActiveLine);
    this.panel.find('li').on('click', event => {
      return this.app.player.setCurrentTime(event.currentTarget.dataset.timestamp);
    });

    return this.search.initInterface(this, this.panel);
  }

  activateLine(line) {
    const $line = $(line);
    if ($line.hasClass('active')) { return; }
    $line.addClass('active');
    return this.scrollToLine(line);
  }

  scrollToLine(elem) {
    if (!elem) { return; }
    if (this.panel.find('ul').width() < 517) {
      return this.panel.find('ul').scrollTop(elem.offsetTop - 80);
    } else {
      return this.panel.find('ul').scrollTop(elem.offsetTop - 50);
    }
  }

  deactivateAll(currentLine) {
    return $(currentLine).siblings().removeClass('active');
  }

  setActiveLine() {
    const {
      currentTime
    } = this.app.player.media;
    const lines = this.panel.find('li');
    if (currentTime <= parseInt(lines.first().data('timestamp'), 10)) {
      this.activateLine(lines[0]);
      return this.deactivateAll(lines[0]);
    } else {
      return _(lines).findLast(line => {
        const lineTime = parseInt(line.dataset.timestamp, 10);
        if (!(currentTime >= lineTime)) { return; }

        this.activateLine(line);
        return this.deactivateAll(line);
      });
    }
  }

  renderPanel() {
    this.panel = $(this.panelHtml());
    rivets.bind(this.panel, this.data);
    return this.panel.hide();
  }

  buttonHtml() {
    return `\
<button class="transcript-button" title="${this.t('transcript.show')}" aria-label="${this.t('transcript.show')}"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="transcript">
  <h3>${this.t('transcript.title')}</h3>

  <div class="search"></div>

  <ul class="transcript-text" pp-html="transcript"></ul>
</div>\
`;
  }
}
Transcript.initClass();

export default Transcript;
