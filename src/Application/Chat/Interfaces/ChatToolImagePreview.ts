export interface ChatToolImagePreview
{
  readonly mediaType: "image/png";
  readonly dataBase64: string;
  readonly width: number;
  readonly height: number;
  readonly subject: string;
}
