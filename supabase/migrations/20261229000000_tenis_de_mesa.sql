-- Tenis de mesa (Czech Liga Pro): se puede predecir quién gana. La jugada estrella sigue siendo de los otros tres deportes.
alter table oddsy_predictions drop constraint if exists oddsy_predictions_sport_check;
alter table oddsy_predictions add constraint oddsy_predictions_sport_check check (sport in ('soccer', 'basketball', 'tennis', 'tabletennis'));
