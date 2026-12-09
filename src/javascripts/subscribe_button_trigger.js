
class SubscribeButtonTrigger {
  // referenceElement is the DOM element after which the script tag should be inserted
  constructor(referenceElement) {
    this.referenceElement = referenceElement;
    this.referenceId = this.referenceElement.id;
    this.id = this.randomId(this.referenceElement.toString());
    this.buildTags();
    this.insert();
  }

  buildTags() {
    this.scriptTag = document.createElement('script');
    this.scriptTag.className = "podlove-subscribe-button";
    this.scriptTag.src = "https://player.podigee-cdn.net/subscribe-button/javascripts/app.js";
    this.scriptTag.dataset.language = 'en';
    this.scriptTag.dataset.size = 'medium';
    this.scriptTag.setAttribute('data-hide', true);
    this.scriptTag.setAttribute('data-buttonid', this.id);

    this.button = document.createElement('button');
    this.button.style.display = 'none';
    return this.button.className = `podlove-subscribe-button-${this.id}`;
  }

  insert() {
    this.referenceElement.parentNode.insertBefore(this.scriptTag, this.referenceElement.nextSibling);
    return this.referenceElement.parentNode.insertBefore(this.button, this.referenceElement.nextSibling);
  }

  randomId(string) {
    const randomPart = Math.floor((1 + Math.random()) * 0x10000).toString(16).substring(1);
    string += randomPart;
    let hash = 0;
    if (string.length === 0) { return hash; }

    const hsh = char => {
      if (isNaN(char)) { return; }
      hash = ((hash<<5)-hash)+char;
      return hash = hash & hash;
    };

    for (let i = 0, end = string.length, asc = 0 <= end; asc ? i <= end : i >= end; asc ? i++ : i--) { hsh(string.charCodeAt(i)); }

    return hash.toString(16).substring(1);
  }

  listen() {
    return window.addEventListener('message', (event => {
      let data;
      try {
        data = JSON.parse(event.data || event.originalEvent.data);
      } catch (error) {
        return;
      }
      if (data.listenTo !== 'subscribeButtonTrigger') { return; }
      if (data.id !== this.referenceId) { return; }

      const {
        detail
      } = data;
      detail.id = this.id;
      event = new CustomEvent('openSubscribeButtonPopup', {detail});
      return document.body.dispatchEvent(event);
    }
    ), false);
  }
}

export default SubscribeButtonTrigger;
