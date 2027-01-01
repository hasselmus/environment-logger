// Forwards Matter motion sensors to an MQTT broker, in the format used by Habitatio:
//   presence/<id>/state         {"occupied":true,"moving":true}, on change and every 15 s
//   presence/<id>/availability  online or offline, retained
// Motion is only passed on. It is not stored in the environmental database.
import mqtt from 'mqtt';

const HEARTBEAT_MS = 15_000;

export class MotionPublisher {
  constructor(config, connect = mqtt.connect) {
    this.sensors = new Map();
    // Without a queue, a reconnect never replays old motion.
    this.client = connect(config.url, {
      username: config.username,
      password: config.password,
      queueQoSZero: false,
      reconnectPeriod: 5000
    });
    this.client.on('connect', () => {
      console.log('[motion] connected to MQTT');
      for (const id of this.sensors.keys()) this.send(id, true);
    });
    let lastError = '';
    this.client.on('error', error => {
      const message = error.message || error.code;
      if (message !== lastError) console.warn(`[motion] MQTT: ${message}`);
      lastError = message;
    });
    this.timer = setInterval(() => {
      for (const id of this.sensors.keys()) this.send(id);
    }, HEARTBEAT_MS);
  }

  // read() returns true, false, or null while the sensor cannot be reached.
  add(id, read) {
    this.sensors.set(id, { read, online: null });
    this.send(id);
  }

  send(id, announce = false) {
    const sensor = this.sensors.get(id);
    if (!sensor || !this.client.connected) return;
    const motion = sensor.read();
    const online = motion !== null;
    if (online) {
      this.client.publish(`presence/${id}/state`, JSON.stringify({ occupied: motion, moving: motion }));
    }
    if (announce || online !== sensor.online) {
      this.client.publish(`presence/${id}/availability`, online ? 'online' : 'offline', { retain: true, qos: 1 });
      sensor.online = online;
    }
  }

  async close() {
    clearInterval(this.timer);
    if (this.client.connected) {
      for (const id of this.sensors.keys()) {
        this.client.publish(`presence/${id}/availability`, 'offline', { retain: true, qos: 1 });
      }
    }
    await this.client.endAsync(!this.client.connected);
  }
}
