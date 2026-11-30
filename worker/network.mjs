import dns from "node:dns";
import https from "node:https";
import { Agent, setGlobalDispatcher } from "undici";

export function createPreferredAddressLookup(dnsLookup = dns.lookup) {
  return function preferredAddressLookup(hostname, options = {}, callback) {
    dnsLookup(hostname, { all: true, verbatim: true }, (error, addresses) => {
      if (error) {
        callback(error);
        return;
      }

      const candidates = options.family
        ? addresses.filter((address) => address.family === options.family)
        : addresses;
      const ipv4 = candidates.filter((address) => address.family === 4);
      const ordered = ipv4.length ? ipv4 : candidates;
      if (!ordered.length) {
        callback(new Error(`No network address available for ${hostname}.`));
        return;
      }

      if (options.all) {
        callback(null, ordered);
        return;
      }
      callback(null, ordered[0].address, ordered[0].family);
    });
  };
}

const preferredAddressLookup = createPreferredAddressLookup();

export function nodeHttpsFetch(input, init = {}) {
  const url = new URL(input);
  if (url.protocol !== "https:") return Promise.reject(new Error("Research API requests must use HTTPS."));

  return new Promise((resolve, reject) => {
    let settled = false;
    const request = https.request(url, {
      method: init.method ?? "GET",
      headers: init.headers,
      lookup: preferredAddressLookup,
      signal: init.signal,
    }, (response) => {
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > 5 * 1024 * 1024) {
          response.destroy(new Error("Research API response exceeded the 5 MB limit."));
          return;
        }
        chunks.push(chunk);
      });
      response.on("error", (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        const body = Buffer.concat(chunks).toString("utf8");
        resolve({
          ok: (response.statusCode ?? 0) >= 200 && (response.statusCode ?? 0) < 300,
          status: response.statusCode ?? 0,
          headers: new Headers(response.headers),
          json: async () => JSON.parse(body),
        });
      });
    });

    request.on("error", (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
    request.end(init.body);
  });
}

setGlobalDispatcher(new Agent({
  connect: {
    lookup: preferredAddressLookup,
  },
}));
