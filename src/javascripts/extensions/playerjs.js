import Extension from '../extension.js';
import Adapter from './playerjs/adapter.js';
import Receiver from './playerjs/receiver.js';

class Playerjs extends Extension {
  static initClass() {
    this.extension = {
      name: 'Playerjs',
      type: 'internal'
    };
  }

  constructor(app) {
    super(app);
    this.receiver = new Receiver();
    new Adapter(this.app, this.receiver);

    this.receiver.ready();
  }

  destroy() {
    return this.receiver.unbind();
  }
}
Playerjs.initClass();

export default Playerjs;
