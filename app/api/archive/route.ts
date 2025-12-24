import { NextResponse } from "next/server";
import JSZip from "jszip";
import { put } from "@vercel/blob";

type GraphPaging<T> = {
  data: T[];
  paging?: {
    next?: string;
  };
};

type GraphUser = {
  id: string;
  name: string;
};

type GraphComment = {
  id: string;
  message?: string;
  created_time: string;
  from?: {
    id: string;
    name: string;
  };
};

type GraphAttachment = {
  description?: string;
  media_type?: string;
  url?: string;
  title?: string;
  target?: {
    id?: string;
    url?: string;
  };
  media?: {
    image?: {
      src?: string;
    };
    source?: string;
  };
  subattachments?: {
    data: GraphAttachment[];
  };
};

type GraphPost = {
  id: string;
  message?: string;
  story?: string;
  created_time: string;
  permalink_url?: string;
  attachments?: {
    data?: GraphAttachment[];
  };
  comments?: {
    data?: GraphComment[];
    summary?: {
      total_count?: number;
    };
  };
};

type GraphPhoto = {
  id: string;
  name?: string;
  created_time: string;
  album?: {
    id?: string;
    name?: string;
  };
  images?: {
    height: number;
    width: number;
    source: string;
  }[];
  link?: string;
};

type AssetDescriptor = {
  url: string;
  path: string;
  kind: "post" | "photo";
  originId: string;
  description?: string;
  mediaType?: string;
};

type AssetResult = AssetDescriptor & {
  status: "success" | "error";
  error?: string;
};

async function fetchGraphJSON<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json"
    }
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(
      `Graph API error (${response.status}): ${errorText || response.statusText}`
    );
  }

  return (await response.json()) as T;
}

async function fetchGraphCollection<T>(
  initialUrl: URL
): Promise<T[]> {
  const items: T[] = [];
  let url: URL | null = initialUrl;

  while (url) {
    const payload: GraphPaging<T> = await fetchGraphJSON<GraphPaging<T>>(
      url.toString()
    );
    if (Array.isArray(payload.data)) {
      items.push(...payload.data);
    }
    if (payload.paging?.next) {
      url = new URL(payload.paging.next);
    } else {
      url = null;
    }
  }

  return items;
}

function buildGraphUrl(
  path: string,
  accessToken: string,
  params?: Record<string, string>
): URL {
  const endpoint = new URL(`https://graph.facebook.com/v18.0/${path}`);
  endpoint.searchParams.set("access_token", accessToken);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      endpoint.searchParams.set(key, value);
    }
  }
  return endpoint;
}

function flattenAttachments(
  attachments?: GraphAttachment[]
): GraphAttachment[] {
  if (!attachments) return [];
  const result: GraphAttachment[] = [];

  for (const attachment of attachments) {
    result.push(attachment);
    if (attachment.subattachments?.data) {
      result.push(...flattenAttachments(attachment.subattachments.data));
    }
  }

  return result;
}

function guessExtension(url?: string, mediaType?: string): string {
  if (!url && !mediaType) return ".bin";
  const safeUrl = url ?? "";
  const extensionMatch = safeUrl.split("?")[0]?.split(".").pop();
  if (extensionMatch && extensionMatch.length <= 5) {
    return `.${extensionMatch.toLowerCase()}`;
  }

  if (mediaType?.includes("video")) return ".mp4";
  if (mediaType?.includes("gif")) return ".gif";
  if (mediaType?.includes("audio")) return ".mp3";
  if (mediaType?.includes("photo") || mediaType?.includes("image")) return ".jpg";

  return ".bin";
}

function cleanFilename(text: string): string {
  return text.replace(/[^a-z0-9_\-]+/gi, "-").replace(/-+/g, "-").toLowerCase();
}

async function downloadAssets(zip: JSZip, assets: AssetDescriptor[]) {
  const results: AssetResult[] = [];

  for (const asset of assets) {
    try {
      const response = await fetch(asset.url);
      if (!response.ok) {
        throw new Error(
          `Falha ao baixar ${asset.url}: ${response.status} ${response.statusText}`
        );
      }
      const arrayBuffer = await response.arrayBuffer();
      zip.file(asset.path, Buffer.from(arrayBuffer));
      results.push({ ...asset, status: "success" });
    } catch (error) {
      results.push({
        ...asset,
        status: "error",
        error: error instanceof Error ? error.message : "Erro desconhecido"
      });
    }
  }

  return results;
}

async function archiveFacebookData(accessToken: string) {
  const userUrl = buildGraphUrl("me", accessToken, { fields: "id,name" });
  const user = await fetchGraphJSON<GraphUser>(userUrl.toString());

  const postsUrl = buildGraphUrl("me/posts", accessToken, {
    fields:
      "id,message,story,created_time,permalink_url,attachments{media_type,description,title,url,target,media{source,image}},comments.limit(100){id,message,created_time,from{id,name}}",
    limit: "100"
  });

  const photosUrl = buildGraphUrl("me/photos", accessToken, {
    type: "uploaded",
    fields: "id,name,created_time,album{id,name},images,link",
    limit: "100"
  });

  const [posts, photos] = await Promise.all([
    fetchGraphCollection<GraphPost>(postsUrl),
    fetchGraphCollection<GraphPhoto>(photosUrl)
  ]);

  const zip = new JSZip();
  const assetQueue: AssetDescriptor[] = [];

  const formattedPosts = posts.map((post, index) => {
    const postFolder = `posts/${String(index + 1).padStart(4, "0")}-${cleanFilename(
      post.id
    )}`;

    const flatAttachments = flattenAttachments(post.attachments?.data);

    const attachments = flatAttachments.map((attachment, attachmentIndex) => {
      const mediaSource =
        attachment.media?.image?.src ??
        attachment.media?.source ??
        attachment.url ??
        attachment.target?.url;

      const extension = guessExtension(mediaSource, attachment.media_type);
      const filename = `attachment-${String(attachmentIndex + 1).padStart(2, "0")}${extension}`;
      const path = `${postFolder}/${filename}`;

      if (mediaSource) {
        assetQueue.push({
          url: mediaSource,
          path,
          kind: "post",
          originId: post.id,
          description: attachment.description ?? attachment.title,
          mediaType: attachment.media_type
        });
      }

      return {
        description: attachment.description,
        mediaType: attachment.media_type,
        sourceUrl: mediaSource,
        localPath: mediaSource ? path : null
      };
    });

    return {
      id: post.id,
      message: post.message,
      story: post.story,
      created_time: post.created_time,
      permalink_url: post.permalink_url,
      attachments,
      comments: post.comments?.data ?? [],
      commentCount:
        post.comments?.summary?.total_count ??
        (post.comments?.data ? post.comments.data.length : 0)
    };
  });

  const formattedPhotos = photos.map((photo, index) => {
    const bestImage = photo.images?.[0];
    const extension = guessExtension(bestImage?.source, "photo");
    const filepath = `photos/${String(index + 1).padStart(4, "0")}-${cleanFilename(
      photo.id
    )}${extension}`;

    if (bestImage?.source) {
      assetQueue.push({
        url: bestImage.source,
        path: filepath,
        kind: "photo",
        originId: photo.id,
        description: photo.name,
        mediaType: "photo"
      });
    }

    return {
      id: photo.id,
      created_time: photo.created_time,
      name: photo.name,
      album: photo.album,
      link: photo.link,
      localPath: bestImage?.source ? filepath : null,
      dimensions: bestImage
        ? { height: bestImage.height, width: bestImage.width }
        : null,
      sources: photo.images
    };
  });

  const assetResults = await downloadAssets(zip, assetQueue);

  const metadata = {
    user,
    generatedAt: new Date().toISOString(),
    totals: {
      posts: formattedPosts.length,
      photos: formattedPhotos.length,
      assetsCaptured: assetResults.filter((asset) => asset.status === "success")
        .length,
      assetsFailed: assetResults.filter((asset) => asset.status === "error").length
    },
    posts: formattedPosts,
    photos: formattedPhotos,
    assets: assetResults
  };

  zip.file("metadata.json", JSON.stringify(metadata, null, 2));

  const archiveBuffer = await zip.generateAsync({ type: "nodebuffer" });

  const filename = `${cleanFilename(user.name || "facebook")}-${new Date()
    .toISOString()
    .replace(/[:.]/g, "-")}.zip`;

  return {
    buffer: archiveBuffer,
    filename,
    metadata
  };
}

function toArrayBuffer(buffer: Buffer): ArrayBuffer {
  const array = new Uint8Array(buffer.length);
  array.set(buffer);
  return array.buffer;
}

async function handleArchive(
  request: Request,
  mode: "manual" | "cron"
): Promise<NextResponse> {
  try {
    let accessToken: string | undefined;

    if (mode === "manual") {
      const body = await request.json();
      accessToken = body?.accessToken;
    } else {
      accessToken =
        process.env.FACEBOOK_USER_ACCESS_TOKEN ??
        process.env.FACEBOOK_ACCESS_TOKEN ??
        undefined;
    }

    if (!accessToken) {
      return NextResponse.json(
        { error: "Token de acesso do Facebook não informado." },
        { status: 400 }
      );
    }

    const { buffer, filename, metadata } = await archiveFacebookData(accessToken);

    if (mode === "cron") {
      try {
        const blobResult = await put(`archives/${filename}`, buffer, {
          access: "public",
          contentType: "application/zip"
        });

        return NextResponse.json({
          ok: true,
          storedAt: blobResult.url,
          filename,
          totals: metadata.totals
        });
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Erro ao salvar arquivo no Blob Storage.",
            filename,
            totals: metadata.totals
          },
          { status: 500 }
        );
      }
    }

    return new NextResponse(toArrayBuffer(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Archive-Filename": filename
      }
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Erro inesperado ao gerar o arquivo.";
    return NextResponse.json(
      {
        error: message
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return handleArchive(request, "manual");
}

export async function GET(request: Request) {
  return handleArchive(request, "cron");
}
