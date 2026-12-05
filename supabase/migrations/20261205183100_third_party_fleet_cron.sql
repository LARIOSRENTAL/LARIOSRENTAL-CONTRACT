create extension if not exists pg_cron;
select cron.schedule('larios-archive-unused-third-party-fleet', '*/10 * * * *',
  'select larios_fleet.expire_third_party_vehicles()');
