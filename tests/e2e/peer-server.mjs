// Local PeerJS server for the browser tests. Runs in its own process (its timers never stop
// on their own) and prints the port it listens on.
import { PeerServer } from 'peer';

PeerServer({ port: Number(process.argv[2] || 0), host: '127.0.0.1', path: '/' }, (server) => {
  console.log(`PORT ${server.address().port}`);
});
