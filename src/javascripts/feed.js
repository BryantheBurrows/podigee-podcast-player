import $ from 'jquery';

class FeedItem {

  constructor(xml, podcastCoverUrl) {
    this._extract = this._extract.bind(this);
    this._mapEnclosure = this._mapEnclosure.bind(this);
    this.xml = xml;
    this.podcastCoverUrl = podcastCoverUrl;
    true;
  }

  episodeAttributes() {
    return {
      title: this._extract('title').html(),
      subtitle: this._findSubtitle(),
      href: this._extract('link').html(),
      url: this._extract('link').html(),
      media: this._mapEnclosure(),
      description: this._cleanDescription(this._extract('description').html()),
      duration: parseInt(this._extract('duration').text(), 10),
      coverUrl: this._extract('image').attr('href') || this.podcastCoverUrl,

      number: null,
      chaptermarks: null,
      embedCode: null
    };
  }

  _extract(elemName) {
    return this[elemName] != null ? this[elemName] : (this[elemName] = $(this.xml).find(elemName));
  }

  _findSubtitle() {
    return this._extract('subtitle').html();
  }

  _cleanDescription(description) {
    if (description.match(/^<!/)) {
      return description.match(/<!\[CDATA\[([\s\S]*)]]>$/)[1];
    } else {
      return description;
    }
  }

  _mapEnclosure() {
    const media = {};
    const enclosure = this._extract('enclosure');
    const url = enclosure.attr('url');
    const type = enclosure.attr('type');
    media[this._enclosureMapping(type)] = url;
    return media;
  }

  _enclosureMapping(type) {
    return {
      'audio/aac': 'm4a',
      'audio/mp4': 'm4a',
      'audio/mpeg': 'mp3',
      'audio/ogg; codecs="vorbis"': 'ogg',
      'audio/ogg; codecs="opus"': 'opus',
    }[type];
  }
}

class Feed {
  constructor(app, feedUrl) {
    this.app = app;
    this.feedUrl = feedUrl;
    true;
  }

  fetch() {
    const self = this;

    this.promise = this.app.externalData.get(this.feedUrl);
    this.promise.done(data => self.episodes = $(data).find('item').map((_, item) => new FeedItem(item, self.podcastCover(data)).episodeAttributes()));

    return self;
  }

  podcastCover(data) {
    return $(data).find('channel image').first().find('url').text() ||
      $(data).find('channel > image').last().attr('href');
  }
}


export default Feed;
