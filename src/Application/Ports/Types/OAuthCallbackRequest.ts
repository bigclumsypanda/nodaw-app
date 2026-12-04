// Fixed-port flows match providers' registered redirect URIs and advertise `localhost`; the socket always binds 127.0.0.1.
export interface OAuthCallbackRequest
{
  readonly port?: number;
  readonly path?: string;
}
