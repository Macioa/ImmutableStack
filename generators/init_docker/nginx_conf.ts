/**
 * The nginx config of the cluster's load balancer: every endpoint's port, spread over the nodes.
 *
 * @module generators/init_docker/nginx_conf
 * @example
 * ```ts
 * import { nginxConf } from "@/generators/init_docker/nginx_conf";
 * const conf = nginxConf(["my_app_node1", "my_app_node2"], [4000, 4001]);
 * ```
 */
const SETTINGS = `# Load balancer of compose.cluster.yaml: one server per endpoint, spread over every node in turn.
# Rewritten with compose.cluster.yaml each time immutable adds a component.

# Docker's DNS: a node that is recreated is found at its new address
resolver 127.0.0.11 valid=5s ipv6=off;

# Websockets ask for an upgrade; every other request leaves the connection to the node open or closed
map $http_upgrade $connection_upgrade {
  default upgrade;
  '' '';
}

proxy_http_version 1.1;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection $connection_upgrade;
proxy_set_header Host $http_host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;

# A node that is down is skipped after 2 seconds, and its request goes to the next one
proxy_connect_timeout 2s;
# Live streams (SSE) reach the browser as they are sent, and may be quiet for long
proxy_buffering off;
proxy_read_timeout 1h;
# The app sets the upload limit
client_max_body_size 0;
`;

const endpointServer = (nodes: string[]) => (port: number) =>
  `upstream port_${port} {
  zone port_${port} 64k;
${nodes.map((node) => `  server ${node}:${port} resolve;`).join("\n")}
}

server {
  listen ${port};
  location / {
    proxy_pass http://port_${port};
  }
}
`;

const nginxConf = (nodes: string[], ports: number[]) =>
  [SETTINGS, ...ports.map(endpointServer(nodes))].join("\n");

export { nginxConf };
