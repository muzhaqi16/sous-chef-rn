type Reply = number | 'held';

/** A request as the store received it. */
interface StoredRequest {
  method: string;
  url: string;
  /** The headers the client set on it, by name. */
  headers: Record<string, string>;
}

/**
 * The object store a presigned upload posts its file to: the network edge
 * under an image upload, which goes over `XMLHttpRequest`, not the API's link.
 * Created, it answers every file posted with 204; `restore` puts the runtime's
 * request back.
 */
export class ObjectStorage {
  /** One call per file posted, in order, with the URL it was posted to. */
  readonly posted = jest.fn<void, [url: string]>();

  /** Every request sent, in order. */
  readonly received: StoredRequest[] = [];

  private readonly replies: Reply[] = [];

  private readonly real = globalThis.XMLHttpRequest;

  constructor() {
    const { posted, received, replies } = this;
    class UploadRequest {
      status = 0;
      statusText = '';
      timeout = 0;
      upload = { onprogress: null };
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      onabort: (() => void) | null = null;
      private method = '';
      private url = '';
      private headers: Record<string, string> = {};
      open(method: string, url: string) {
        this.method = method;
        this.url = url;
      }
      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }
      abort() {
        this.onabort?.();
      }
      send() {
        const { method, url, headers } = this;
        received.push({ method, url, headers });
        posted(url);
        const reply = replies.shift() ?? 204;
        if (reply === 'held') return;
        this.status = reply;
        void Promise.resolve().then(() => this.onload?.());
      }
    }
    install(UploadRequest);
  }

  /**
   * The next files posted are answered with these, in order: a status, or
   * `held`, open until the upload is stopped. Any after them get 204.
   */
  answersNext(...replies: Reply[]): this {
    this.replies.push(...replies);
    return this;
  }

  restore(): void {
    install(this.real);
  }
}

function install(value: unknown) {
  Object.defineProperty(globalThis, 'XMLHttpRequest', {
    value,
    configurable: true,
    writable: true,
  });
}
