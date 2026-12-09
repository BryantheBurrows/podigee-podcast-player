
class Receiver {
  static initClass() {
  
    this.prototype.context = 'player.js';
    this.prototype.version = '0.0.11';
  
    this.prototype.supported = {
      events: [
        'play',
        'pause',
        'ended',
        'error',
        'timeupdate',
        'subscribeIntent'
      ],
      methods: [
        'play',
        'pause',
        'addEventListener',
        'removeEventListener',
        'getPaused',
        'getDuration',
        'setCurrentTime',
        'getCurrentTime',
        'setConfiguration'
      ]
    };
  
    this.prototype.methods = {};
    this.prototype.eventListeners = {};
  }
  constructor() {
    this.receive = this.receive.bind(this);
    this.send = this.send.bind(this);
    this.emit = this.emit.bind(this);
    this.isReady = false;
    window.addEventListener('message', this.receive);
  }

  unbind() {
    return window.removeEventListener('message', this.receive);
  }

  receive(e) {
    let data;
    try {
      data = window.JSON.parse(e.data);
    } catch (error) {
      console.debug("[podigee] error handling player.js data:", error, e);
      return;
    }

    if (!data.method) {
      return false;
    }

    if (data.context !== this.context) {
      return false;
    }

    if (this.supported.methods.indexOf(data.method) === -1) {
      this.emit('error', {
        code: 2,
        msg: `Invalid Method ${data.method}`
      }
      );
      return false;
    }

    const listener = (data.listener != null) ? data.listener : null;

    if  (data.method === 'addEventListener') {
      if (this.eventListeners.hasOwnProperty(data.value)) {
        if (this.eventListeners[data.value].indexOf(listener) === -1) {
          this.eventListeners[data.value].push(listener);
        }
      } else {
        this.eventListeners[data.value] = [listener];
      }

      if ((data.value === 'ready') && this.isReady) {
        return this.ready();
      }

    } else if  (data.method === 'removeEventListener') {
      if (this.eventListeners.hasOwnProperty(data.value)) {
        const index = this.eventListeners[data.value].indexOf(listener);

        if (index > -1) {
          this.eventListeners[data.value].splice(index, 1);
        }

        if (this.eventListeners[data.value].length === 0) {
          return delete this.eventListeners[data.value];
        }
      }

    } else {
      return this.get(data.method, data.value, listener);
    }
  }

  get(method, value, listener) {
    if (!this.methods.hasOwnProperty(method)) {
      this.emit('error', {
        code: 3,
        msg: `Method Not Supported '${method}'`
      }
      );
      return false;
    }

    const func = this.methods[method];

    if (method.substr(0,3) === 'get') {
      const callback = val => {
        return this.send(method, val, listener);
      };

      return func.call(this, callback);
    } else {
      return func.call(this, value);
    }
  }

  on(event, callback) {
    return this.methods[event] = callback;
  }

  send(event, value, listener) {
    const data = {
      context: this.context,
      version: this.version,
      event
    };

    if (value != null) {
      data.value = value;
    }

    if (listener != null) {
      data.listener = listener;
    }

    const msg = JSON.stringify(data);
    return window.parent.postMessage(msg, '*');
  }

  emit(event, value) {

    if (!this.eventListeners.hasOwnProperty(event)) {
      return false;
    }

    Object.keys(this.eventListeners).map(key => {
      return this.eventListeners[key].map(listener => {
        return this.send(event, value, listener);
      });
    });

    return true;
  }

  ready() {
    this.isReady = true;

    const data = {
      src: window.location.toString(),
      events: this.supported.events,
      methods: this.supported.methods
    };

    if (!this.emit('ready', data)) {
      return this.send('ready', data);
    }
  }
}
Receiver.initClass();

export default Receiver;
