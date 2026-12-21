## 114. Every job shows the picture it comes from

Owner, 19 Dec: "all jobs should have the thumbnail it's coming from".

* A YouTube link gets `source.thumbnailUrl` (`https://i.ytimg.com/vi/{id}/hqdefault.jpg`) when the job is created, so the
  card has its picture at once. The agent replaces it with yt-dlp's own once it has read the link.
* An uploaded video gets one frame (10 % in, at most 5 s, 320 px wide) as a `data:image/jpeg;base64,` address in
  `source.thumbnailUrl`, made in the Get the video step. It lives with the job, so it outlives the upload (14 days).
  Best effort: if ffmpeg fails the card keeps its upload icon. Jobs made before this keep the icon.
