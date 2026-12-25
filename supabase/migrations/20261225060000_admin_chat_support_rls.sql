-- Allow verified platform administrators to reply in any existing conversation.
-- The admin identity is checked server-side through private.is_platform_admin().
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS sender_is_admin boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION private.set_message_sender_admin_flag()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.sender_is_admin := private.is_platform_admin();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_set_sender_admin_flag ON public.messages;
CREATE TRIGGER messages_set_sender_admin_flag
BEFORE INSERT ON public.messages
FOR EACH ROW
EXECUTE FUNCTION private.set_message_sender_admin_flag();

DROP POLICY IF EXISTS messages_platform_admin_insert ON public.messages;
CREATE POLICY messages_platform_admin_insert
ON public.messages
FOR INSERT
TO authenticated
WITH CHECK (
  private.is_platform_admin()
  AND sender_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.conversations AS c
    WHERE c.id = messages.conversation_id
  )
);

DROP POLICY IF EXISTS chatimg_platform_admin_insert ON storage.objects;
CREATE POLICY chatimg_platform_admin_insert
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'chat-images'
  AND private.is_platform_admin()
  AND EXISTS (
    SELECT 1
    FROM public.conversations AS c
    WHERE c.id::text = (storage.foldername(objects.name))[1]
  )
);
