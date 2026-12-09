import $ from 'jquery';
import _ from 'lodash';
import Extension from '../extension.js';
import PlaylistItem from './playlist/playlist_item.js';
import PlaylistLoader from './playlist/playlist_loader.js';

class Playlist extends Extension {
  static initClass() {
    this.extension = {
      name: 'Playlist',
      type: 'panel'
    };
  
    this.prototype.defaultOptions = {
      showOnStart: false,
      disabled: false
    };
  
    this.prototype.playlist = [];
  
    this.prototype.currentEpisode = null;
  }

  constructor(app) {
    super(app);
    this.finishLoading = this.finishLoading.bind(this);
    this.currentIndex = this.currentIndex.bind(this);
    this.setCurrentEpisode = this.setCurrentEpisode.bind(this);
    this.click = this.click.bind(this);
    this.playPrevious = this.playPrevious.bind(this);
    this.playNext = this.playNext.bind(this);
    this.isFirstEntry = this.isFirstEntry.bind(this);
    this.isLastEntry = this.isLastEntry.bind(this);
    this.setSkippingAvailability = this.setSkippingAvailability.bind(this);
    this.loadMoreEpisodes = this.loadMoreEpisodes.bind(this);
    this.buildPlaylistItem = this.buildPlaylistItem.bind(this);
    this.renderPlaylistItems = this.renderPlaylistItems.bind(this);
    this.renderPanel = this.renderPanel.bind(this);
    this.options = _.extend(this.defaultOptions, this.app.extensionOptions.Playlist);
    if (this.options.disabled) { return; }

    if (!this.app.podcast.hasEpisodes()) { return; }

    if (this.app.podcast.episodes.length) {
      this.finishLoading();
    } else {
      this.app.playlistLoader = new PlaylistLoader(this.app);
      this.app.playlistLoader = new PlaylistLoader(this.app);
      this.app.playlistLoader.loadEpisodes().done(this.finishLoading);
    }
  }

  finishLoading() {
    this.episodes = this.app.podcast.episodes;
    this.renderPanel();
    this.renderButton();

    this.app.theme.addExtension(this);
    return this.setCurrentEpisode();
  }
  currentIndex() { return this.playlist.indexOf(this.currentEpisode); }
  setCurrentEpisode() {
    const current = this.app.player.currentFile();
    if (current) {
      const cleanedCurrent = this.cleanFile(current);
      this.currentEpisode = _.find(this.playlist, episode => {
        episode.deactivate();
        const filteredMedia = _.filter(episode.media, file => {
          const cleanedFile = this.cleanFile(file);
          return cleanedCurrent === cleanedFile;
        });
        return filteredMedia.length;
      });
    } else {
      this.currentEpisode = this.playlist[0];
    }
    if (this.currentEpisode) {
      this.currentEpisode.activate();
      return this.setSkippingAvailability();
    }
  }

  cleanFile(file) {
    file = file.split('?')[0];
    file = file.split('.');
    file.pop();
    return file.join('.');
  }

  click(event) {
    if (this.currentEpisode && (event.data === this.currentEpisode.feedItem)) {
      return this.app.player.playPause();
    } else {
      return this.app.switchEpisode(event.data);
    }
  }

  playPrevious() {
    if (this.isFirstEntry()) { return; }

    const prevItem = this.playlist[this.currentIndex() + 1];
    return this.app.switchEpisode(prevItem.episode);
  }

  playNext() {
    if (this.isLastEntry()) { return; }

    const nextItem = this.playlist[this.currentIndex() - 1];
    return this.app.switchEpisode(nextItem.episode);
  }

  isFirstEntry() {
    return (this.currentIndex() + 1) > this.playlist.length;
  }

  isLastEntry() {
    return this.currentIndex() === 0;
  }

  setSkippingAvailability() {
    this.app.theme.skipBackwardElement.removeClass('disabled');
    this.app.theme.skipForwardElement.removeClass('disabled');
    if (this.isLastEntry()) {
      this.app.theme.skipForwardElement.addClass('disabled');
    }
    if (this.isFirstEntry()) {
      return this.app.theme.skipBackwardElement.addClass('disabled');
    }
  }

  loadMoreEpisodes() {
    return this.app.playlistLoader.loadNextPage().done(data => {
      if (data.episodes.length === 0) {
        return this.panel.find('button.load-more').hide();
      } else {
        return this.renderPlaylistItems(data.episodes);
      }
    });
  }

  buildPlaylistItem(episode, index) {
    const playlistItem = new PlaylistItem(episode, this.click);
    this.playlist.push(playlistItem);
    return playlistItem;
  }

  renderPlaylistItems(episodes) {
    const list = this.panel.find('ul');
    const items = _.map(episodes, this.buildPlaylistItem);
    _.each(items, item => list.append(item.render()));
    return list.scrollTop(100000);
  }

  renderPanel() {
    this.panel = $(this.panelHtml());

    this.renderPlaylistItems(this.episodes);

    const loadMoreButton = this.panel.find('button.load-more');
    if (this.app.podcast.playlistUrl != null) {
      loadMoreButton.on('click', this.loadMoreEpisodes);
    } else {
      loadMoreButton.hide();
    }
    return this.panel.hide();
  }

  buttonHtml() {
    return `\
<button class="playlist-button" title="${this.t('playlist.show')}" aria-label="${this.t('playlist.show')}"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="playlist">
  <h3>${this.t('playlist.title')}</h3>

  <ul></ul>

  <div class="buttons">
    <button class="load-more">${this.t('playlist.load_more')}</button>
  </div>
</div>\
`;
  }
}
Playlist.initClass();

export default Playlist;
