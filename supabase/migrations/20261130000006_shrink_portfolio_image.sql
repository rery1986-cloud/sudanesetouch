-- G31: point one portfolio item to a smaller copy of its image (original file stays in storage, nothing deleted)
update public.portfolio_items
set image_url = 'https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/514ac918-4ded-422a-af56-22b4a436b6b1/shrunk_1795789745207.jpg'
where id = '4eab277c-e976-4073-9172-18a148c7e79b'
  and image_url = 'https://gjoybqpjmiobsoskzlgf.supabase.co/storage/v1/object/public/media/997fad4c-84c2-4882-81e4-82e3840f062c/1795789745207.jpg';
