import $ from 'jquery';
import _ from 'lodash';
import elasticlunr from 'elasticlunr';
import rivets from 'rivets';

class TranscriptSearch {
  static initClass() {
  
    this.prototype.results = [];
  
    this.prototype.currentSearchResultIndex = 1;
  
    this.prototype.data = {
      currentIndex: 0,
      resultCount: 0,
      query: null
    };
  }
  constructor(app) {
    this.app = app;
    this.setupIndex();
  }

  setupIndex() {
    this.index = elasticlunr(function() {
      this.addField('time');
      this.addField('speaker');
      this.addField('text');
      return this.setRef('timestamp');
    });
    return this.index.pipeline.reset();
  }

  addLine(line) {
    return this.index.addDoc(line.data);
  }

  find(query) {
    return this.index.search(query, {
      fields: {
        speaker: {boost: 1},
        text: {boost: 1}
      },
      expand: true
    }
    );
  }

  initInterface(transcripts, elem) {
    const searchInterface = elem.find('.search');
    const html = this.render();
    searchInterface.append(html);
    const searchResult = searchInterface.find('.search-result');
    const searchInput = searchInterface.find('input');
    const searchClear = searchInterface.find('.search-clear');
    const searchPrevResult = searchResult.find('.search-result-prev');
    const searchNextResult = searchResult.find('.search-result-next');
    const searchResultSize = searchResult.find('.search-result-size');

    const transcriptLines = elem.find('.transcript-text li');
    let elems = [];

    const nextResult = () => {
      if (this.currentSearchResultIndex < this.results.length) {
        this.currentSearchResultIndex = this.currentSearchResultIndex + 1;
      } else {
        this.currentSearchResultIndex = 1;
      }

      transcripts.scrollToLine(elems[this.currentSearchResultIndex - 1]);
      return this.updateSearchResult();
    };

    const prevResult = () => {
      if (this.currentSearchResultIndex > 1) {
        this.currentSearchResultIndex = this.currentSearchResultIndex - 1;
      } else {
        this.currentSearchResultIndex = this.results.length;
      }

      transcripts.scrollToLine(elems[this.currentSearchResultIndex - 1]);
      return this.updateSearchResult();
    };

    searchInput.on('keyup', event => {
      if (event.keyCode === 13) {
        return nextResult();
      }

      this.query = (this.data.query = event.target.value);

      this.results = _.sortBy(this.find(this.query), r => parseInt(r.ref, 10));

      transcriptLines.removeClass('search-highlight');

      if (this.results.length) {
        elems = this.results.map((function(result, index) {
          elem = _.find(transcriptLines, line => {
            return line.dataset.timestamp === result.ref;
          });
          return elem;
        }), this);

        $(elems).addClass('search-highlight');

        this.updateSearchResult();
        transcripts.scrollToLine(elems[this.currentSearchResultIndex - 1]);

        searchPrevResult.off('click').on('click', prevResult);
        return searchNextResult.off('click').on('click', nextResult);
      } else {
        this.currentSearchResultIndex = 1;
        return this.updateSearchResult();
      }
    });

    return searchClear.on('click', function(event) {
      searchInput.val(null);
      return searchInput.trigger('keyup');
    });
  }
  updateSearchResult() {
    if (this.results.length) {
      this.data.currentIndex = this.currentSearchResultIndex;
    } else {
      this.data.currentIndex = 0;
    }
    return this.data.resultCount = this.results.length;
  }

  render() {
    const html = $(this.html());
    rivets.bind(html, this.data);
    return html;
  }

  t(key) { return this.app.i18n.t(key); }

  html() {
    return `\
<div class="search-result" pp-show="query">
  <button class="search-result-prev"></button>
  <span class="search-result-size">{currentIndex}/{resultCount}</span>
  <button class="search-result-next"></button>
</div>
<input type="text" class="search-input" placeholder="${this.t('transcript.search')}">
<button class="search-clear" pp-show="query">&times;</button>\
`;
  }
}
TranscriptSearch.initClass();
export default TranscriptSearch;
