import $ from 'jquery';

// This serves as an example as well as the base class for extionsions

class Extension {
  static initClass() {
    this.extension = {
      name: 'Extension',
      type: 'default'
    };
  
    this.prototype.defaultOptions = {};
  }

  constructor(app) {
    this.destroy = this.destroy.bind(this);
    this.renderButton = this.renderButton.bind(this);
    this.renderPanel = this.renderPanel.bind(this);
    this.app = app;
  }

  destroy() {  }

  renderButton() {
    this.button = $(this.buttonHtml());
    return this.button.on('click', () => {
      return this.app.theme.togglePanel(this.panel);
    });
  }

  renderPanel() {
    this.panel = $(this.panelHtml());
    return this.panel.hide();
  }

  t(key) { return this.app.i18n.t(key); }

  buttonHtml() {
    return `\
<button class="fa fa-bookmark" title="Show example extension"></button>\
`;
  }

  panelHtml() {
    return `\
<div class="example">
  <h3>Example</h3>

  <p>This is an example</p>
</div>\
`;
  }

  name() { return this.constructor.extension.name; }
}
Extension.initClass();

export default Extension;
