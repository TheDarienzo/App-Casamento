-- O app passa a ser servido também pelo Railway (serviço Website, projeto
-- "casamento"). Endereço novo entra na lista de CORS antes de publicar.
update configuracao
   set valor = valor || ',https://app-production-ee3008d8.up.railway.app'
 where chave = 'origens_permitidas'
   and position('app-production-ee3008d8.up.railway.app' in valor) = 0;
