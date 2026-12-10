/* Shared media bucket uploader; callers retain current path, validation and UX. */
async function uploadPublicMedia(file, path) {
  const result = await supabaseClient.storage.from("media").upload(path, file, { contentType: file.type, upsert: false });
  if (result.error) return { error: result.error, publicUrl: null };
  return { error: null, publicUrl: supabaseClient.storage.from("media").getPublicUrl(path).data.publicUrl };
}
