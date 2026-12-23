-- Foto própria da página do convite, em alta resolução. A foto do app
-- (casamentos.foto) viaja dentro do estado sincronizado e por isso é
-- pequena; esta fica fora do estado e só é enviada quando o casal escolhe
-- a foto. O convite usa esta; se estiver vazia, cai na do app.
alter table convite add column if not exists foto text not null default '';

create or replace function foto_convite_valida(t text) returns boolean
language sql immutable set search_path = public as $$
  select t = '' or (
    length(t) <= 1200000
    and t ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$'
  );
$$;

-- grava (ou apaga, com '') a foto do convite do casal
create or replace function definir_foto_convite(p_casal uuid, p_foto text) returns jsonb
language plpgsql set search_path = public as $$
declare v_foto text := coalesce(p_foto, '');
begin
  if not foto_convite_valida(v_foto) then
    return jsonb_build_object('erro', 'foto_invalida');
  end if;
  insert into convite (casal_id, slug)
    values (p_casal, 'casamento-' || left(p_casal::text, 8))
    on conflict (casal_id) do nothing;
  update convite set foto = v_foto where casal_id = p_casal;
  return jsonb_build_object('ok', true, 'tamanho', length(v_foto));
end;
$$;

create or replace function convite_info(p_slug text) returns jsonb
language sql stable set search_path = public as $$
  select case when not v.publicado then jsonb_build_object('publicado', false)
    else jsonb_build_object(
      'publicado', true,
      'noiva', c.noiva, 'noivo', c.noivo,
      'data', c.data_casamento,
      'foto', coalesce(nullif(v.foto, ''), c.foto),
      'titulo', v.titulo, 'mensagem', v.mensagem,
      'local', coalesce(nullif(v.local_nome, ''), c.local),
      'endereco', v.endereco, 'mapa', v.mapa_link,
      'presentesLink', v.presentes_link, 'presentesTexto', v.presentes_texto,
      'pixChave', v.pix_chave, 'pixNome', v.pix_nome,
      'traje', v.traje,
      'prazo', coalesce(to_char(v.prazo_confirmacao, 'YYYY-MM-DD'), '')
    ) end
  from convite v join casamentos c on c.id = v.casal_id
  where v.slug = lower(trim(p_slug));
$$;
