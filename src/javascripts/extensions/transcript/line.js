import $ from 'jquery';
import rivets from 'rivets';

class TranscriptLine {
  static initClass() {
  
    this.prototype.defaultHtml =
      `\
<li class="transcript-line" pp-data-timestamp="timestamp">
  <span class="transcript-line-timestamp" pp-if="time">{ time }</span>
  <span class="transcript-line-speaker" pp-if="speaker">
    [{ speaker }]
  </span>
  <span class="transcript-line-text" pp-if="text" pp-html="text"></span>
</li>\
`;
  }
  constructor(data) {
    this.render = this.render.bind(this);
    this.data = data;
  }

  render() {
    this.line = $(this.defaultHtml);
    rivets.bind(this.line, this.data);
    return this.line;
  }
}
TranscriptLine.initClass();

export default TranscriptLine;
