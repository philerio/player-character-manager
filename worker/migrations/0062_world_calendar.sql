-- The campaign calendar has its own civil clock. Preserve the existing
-- campaignTimeZone setting and every previously committed deadline.
-- Months and weekdays start at 1 (Morndas). The moon reference matches
-- the observed new moon on Low Night 2 in the original calendar.
-- Only shared observances belong here. No personal events or imports.
INSERT INTO settings(key,value) VALUES ('world.calendar', json('
{
  "version": 1,
  "zone": "America/New_York",
  "epochYear": 2026,
  "era": "2E",
  "startYear": 131,
  "newMoon": "2026-12-02",
  "months": [
    "Dawnlight",
    "Low Morning",
    "First Seed",
    "God''s Rain",
    "High Sun",
    "Second Seed",
    "High Harvest",
    "Twilight",
    "Sun''s Dusk",
    "Last Harvest",
    "God''s Rest",
    "Low Night"
  ],
  "weekdays": [
    "Morndas",
    "Torndas",
    "Wednas",
    "Turdas",
    "Frahdas",
    "Satirdas",
    "Sondas"
  ],
  "holidays": [
    {
      "title": "Rebirth",
      "month": 1,
      "day": 1,
      "description": "The new year begins. Farmers sow their first crops as the weather warms."
    },
    {
      "title": "Theodalia",
      "month": 1,
      "ordinal": 4,
      "weekday": 5,
      "description": "Musicians, gamblers and hopeful suitors celebrate St. Theodal from dusk until dawn."
    },
    {
      "title": "Eras''s Hunt",
      "month": 2,
      "day": 15,
      "description": "Nobles and commoners hunt in honor of Eras. Villagers decorate their homes with Grudnam’s symbols."
    },
    {
      "title": "St. Pelia''s Day",
      "month": 4,
      "day": 1,
      "harvest": true,
      "description": "The first harvest and the planting of summer crops honor St. Pelia."
    },
    {
      "title": "Lorgar''s Pardon",
      "month": 5,
      "ordinal": 1,
      "weekday": 3,
      "description": "Duels and the forgiveness of private debts mark this night. Lorgar’s clerics fast and contemplate the law."
    },
    {
      "title": "St. Elysia''s Bounty",
      "month": 5,
      "ordinal": 4,
      "weekday": 7,
      "days": 2,
      "harvest": true,
      "description": "Two days of feasting mark the first summer harvest. Households empty their stores to make room for fresh crops."
    },
    {
      "title": "The Founding",
      "month": 6,
      "day": 14,
      "description": "Cities hold military parades and smaller towns honor their soldiers to celebrate the founding of Damland."
    },
    {
      "title": "St. Frindr''s Miracle",
      "month": 8,
      "day": 1,
      "description": "People reflect and air grievances in memory of Frindr, the betrayed hero whom St. Leodemus raised from the dead."
    },
    {
      "title": "Lord''s Day",
      "month": 9,
      "ordinal": 1,
      "weekday": 4,
      "description": "Travelers set out and competitors test their strength to mark victory over Haakon. Charm holds the largest celebrations."
    },
    {
      "title": "All-Harvest",
      "month": 10,
      "ordinal": 4,
      "weekday": 7,
      "harvest": true,
      "description": "Communal dinners, preserved meats and gifts close the final harvest of the year."
    },
    {
      "title": "Remembrance Day",
      "month": 10,
      "day": 29,
      "place": "Winterfell",
      "description": "At dusk, Winterfell remembers those lost in the sack of the city and honors Jarl Vahe’s return."
    },
    {
      "title": "Charter''s Day",
      "month": 12,
      "day": 15,
      "description": "Feasts recall the day the First King entrusted power to the Jarls and lesser nobles."
    },
    {
      "title": "Ascension Day",
      "month": 12,
      "day": 25,
      "description": "The faithful celebrate St. Beryllus’s ascent to rule the Astral Sea."
    },
    {
      "title": "Last Night",
      "month": 12,
      "day": 31,
      "description": "The final night of the year, on the eve of Rebirth."
    }
  ]
}
'));
