# Campaign Bot guide to the Inhabitants workbook

Use the supplied workbook for one regional hex. Return an editable Excel file and a short list of unresolved questions for the DM. Keep the template tabs, headers, coordinate strings, dropdowns and discovery settings. Use the provided maps and notes. Do not invent headcounts, reveal secrets or publish the map.

## What changed

Record each **place** once, then give each counted **group** its own Population row. A pond can contain a community, a nest, a dungeon and ordinary wildlife. Each can be recorded separately. Use the **Locations** tab for the 37 available symbols and their usual discovery rules.

| What the source describes                                     | How to record it                                                                                                                                                                  |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A village and a druid order sharing a subhex                  | Keep the village. Give the order a named **Druid Circle** site. Record the two groups separately. Count exempt druids as **Tax-exempt residents**.                                |
| An organized monster society, including intelligent creatures | Choose **Monster Community**. Use **Hostiles** for potential threats or **Creatures** for other counted monsters. Record their actual reaction separately.                        |
| A specific den, brood or lair                                 | Choose **Monster Nest**. Enter only the confirmed number belonging to that nest.                                                                                                  |
| An actual dungeon                                             | Set **Dungeon?** in D to Yes. Put the name in S, discovery in T and private **Dungeon Contents** in X. Include known occupants, hazards or purpose. Leave unknown contents blank. |
| Animals in the ecosystem                                      | List incidental species in **Wildlife** in Y. Leave them out of Population unless the DM identifies a specific counted group.                                                     |

**Monsters are never taxable.** Intelligence and reaction do not determine tax status. A potential hostile encounter can have a Neutral reaction. The count belongs to the named group alone.

When converting an older workbook, check what each Dungeon flag meant. Replace a flag used only as a monster marker with the appropriate community or nest. Retain a real dungeon alongside a group if both exist. Leave ambiguous sites for the DM to review. Preserve existing private notes and restrictions.

## Place the sites

1. Keep one row per printed subhex on **Inhabitants**, including all 61 coordinates. Preserve the decimal in addresses such as `2.0`.
2. Choose the main community type in **Settlement?** (E) and give it a name in F. A druid circle, shire, monster community or monster nest can go here. **Shire** means a halfling settlement. It has its own map symbol and uses Hamlet services. Use the Population tab for its residents and taxable count. Put a second site in **Point of Interest** (M) with its name in N. Use Q and O respectively for their discovery settings.
3. Use **Sites** for any further places. Enter the same Hex, a type, a distinct site name, the ruled setting if applicable, discovery and optional private **DM Notes** in F. Use this for additional dungeons too. A place entered on Inhabitants should not be repeated on Sites.
4. Use **DM reveal only** for secrets. Mark a stronghold as ruled only when confirmed. Keep private facts out of **Inhabitants** column C because scouts may see it. Put private details about the entire subhex in K. Store each group's reaction in **Population** F. Reserve **Inhabitants** J for a general reaction.

## Dungeon discovery

Use **Scouting** in **Dungeon Discovery** (T) when scouts can find the dungeon with DM approval. Leave T blank or choose **DM reveal only** for a secret dungeon. The same choices apply to additional dungeons on **Sites**.

Any dungeon in the searched subhex sends the report to **DM Home → Needs your decision**, even when another location provides the map symbol. Each dungeon starts hidden. The DM can share the other findings, show only ruins, or reveal the dungeon by name. Never copy private contents from X or site notes into a player report. A **Monster Nest** or **Monster Community** by itself does not trigger dungeon review.

## Mark established fields

Use **Hex** in column A for the location and **Fields** in U for the farm. Set U to **Yes** on each land subhex with established farmland. For example, the Example tab marks 3.4 and 5.4. A village and a farm may share a row. Do not create a site or a population group for each crop.

Each full farmed subhex represents eight fields. New farms start at **60% cereal, 10% cotton and 30% pasture**. Leave the percentages to Campaign Manager. The player or DM can change them later under **Improvements and crops → Change crop mix**. A saved plan survives reimport.

Leave U blank to preserve an existing marking. Use **No** only if the DM confirms removal. The older **Farmland** terrain implies **Yes** when U is blank. Omit proposed farms until established. Do not infer a farm from a settlement, livestock or population alone. Use V and W for road and river connections. Enter adjacent subhex addresses, separated by commas. Add **Stop** to end a route inside a border subhex.

## Count each group once

Use **Population** for a detailed subhex. Fill in one row per group. Include all groups for that coordinate. Leave H, I and L blank on its **Inhabitants** row. If keeping existing summary numbers, make sure they match the breakdown. Skip the example tabs when importing.

| Hex | Site Name           | Group              | Type                 | Count | Reaction  |
| --- | ------------------- | ------------------ | -------------------- | ----: | --------- |
| 3.4 | Alderford           | Villagers          | Taxable residents    |   128 |           |
| 3.4 |                     | Druid Circle       | Tax-exempt residents |    56 |           |
| 3.4 | Briar Fort          | Bandits            | Hostiles             |    20 |           |
| 3.4 | Alderford           | Visiting merchants | Travelers            |     7 |           |
| 3.4 |                     | Wolves             | Creatures            |     3 |           |
| 2.7 | Willow Court        | Water sprites      | Hostiles             |    32 | Neutral   |
| 3.7 | Thorn Den           | Giant spiders      | Creatures            |     6 | Defensive |
| 6.7 | Circle of the Pines | Druids             | Tax-exempt residents |    25 | Friendly  |

In this fictional example, 3.4 has 184 residents, 128 taxable and 64 potential workers before other limits or assignments. The unnamed circle has no known site name here. When a circle has a name, give it a site and copy the name into the Population row. At 2.7 the count of 32 belongs only to the water sprites at Willow Court. The herons and frogs in Wildlife have no assigned count.

- **Hex** and **Site Name** together identify a single place on Inhabitants or Sites. Copy the exact name. A Settlement Name needs a type from **Settlement?** on the same row. A **Dungeon?** flag creates a separate site. If a local term has no matching type, ask the DM which map symbol to use and keep the original term in DM Only Information.
- Include hostiles in the **Population** breakdown even when the settlement's residents are friendly. For hostiles elsewhere in the same subhex, leave **Site Name** blank and fill in **Group**.
- **Group** names the community. For a group without a map symbol, leave Site Name blank and enter a Group. Use distinct names for multiple groups of the same type at a site.
- **Type** uses the five choices above. Use the campaign rule that a village’s residents are taxable. Keep explicitly exempt communities separate. Count a hostile group once, even if its members are creatures. Ask the DM about unclear classifications.
- **Count** is a whole number of individuals. Use zero only when confirmed. Do not convert households, dice ranges or vague descriptions into assumed headcounts. If a breakdown is incomplete, leave that entire subhex off Population, keep only reliable summary figures and flag the gap for the DM.
- **Reaction** is optional. Copy the known disposition for this group, such as Neutral or Defensive. Leave it blank if unknown.

## Check before returning the file

If summary counts are retained, H equals the sum of Hostiles, I equals Taxable residents plus Tax-exempt residents, and L equals Taxable residents alone. Travelers and Creatures stay outside all three. Leave unknowns blank. When monsters and taxpayers share a subhex, always link each taxable group to its own named non-monster site on Population.

Check for duplicate groups, misspelled or ambiguous sites, a taxable count higher than the resident count, and any conflicting totals. Sort whole rows together. On revisions include the entire breakdown for every changed subhex. Removing every row for a subhex leaves existing groups in place on World reimport. Flag removals for the DM. The DM can inspect **Check population by site** in the import preview and resolve later census differences in **Manage census**.
