# Tonal-balance targets

The automatic master moves a song's long-term spectrum toward the target of its profile (`master profile=`). The targets are NoDAW's own data, derived by `scripts/mastering/derive-tonal-targets.mjs` from the recordings below. No audio is committed; the list pins every file's sha256 (`scripts/mastering/reference-tracks.json`).

Method: each file is decoded to 48 kHz, its loudest 20 s are measured in ISO 1/3-octave bands relative to their integrated loudness (`crates/dsp/src/analysis/tonal.rs`), and each profile takes the median per band (smoothed over three bands) with half the interquartile range as tolerance. `neutral` is the median over every track. Sources are MP3, which roll off at the top, so the master judges the bands from 40 Hz to 10 kHz only (`TONE_JUDGED_HZ`). Licenses were read from each source's metadata at discovery time.

Limitations: ccMixter and netlabel releases are independent productions, not chart masters; the curves describe how openly licensed music in each genre is balanced. Replace or extend the list and rerun the script to refine them.

`metal`: ccMixter holds almost no metal, so its recordings are picked by hand (`ARCHIVE_METAL` in the script) from netlabel and artist releases on the Internet Archive whose license comes from the rights holder, at most two per release.

## neutral (86 tracks)

Median over every track of the other profiles.

## pop (8 tracks)

- [Stop (One More Time Remix 2011)](https://ccmixter.org/files/Ghost_k/34222) by Ghost_k (Ghost Kollective), Attribution (http://creativecommons.org/licenses/by/2.5/)
- [all the time (dogmix)](https://ccmixter.org/files/oldDog/24618) by oldDog, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Girls like you](https://ccmixter.org/files/JeffSpeed68/44932) by Stefan Kartenberg, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Where You Are Now](https://ccmixter.org/files/Benjamin_Orth/33036) by Benjamin Orth, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Give It Up](https://ccmixter.org/files/stevieb357/32265) by Steven M Bryant, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Stille Nacht](https://ccmixter.org/files/admiralbob77/34883) by Admiral Bob, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Again and Again](https://ccmixter.org/files/TheDICE/37674) by TheDICE, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Rock Version - How Do I Make You See](https://ccmixter.org/files/ramblinglibrarian/25641) by Ivan Chew, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)

## rock (8 tracks)

- [Spinnin'](https://ccmixter.org/files/AlexBeroza/32423) by Alex, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Turning Into Normal (What Once Felt Strange)](https://ccmixter.org/files/SackJo22/43036) by SackJo22, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Dollheads](https://ccmixter.org/files/ramblinglibrarian/25202) by Ivan Chew, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Paint the Sky](https://ccmixter.org/files/hansatom/50718) by Hans Atom, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Music Through Love](https://ccmixter.org/files/mindmapthat/39205) by Kara Square, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Dark Side of your Heart](https://ccmixter.org/files/VJ_Memes/34424) by Jeris, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Two Guitars](https://ccmixter.org/files/admiralbob77/35879) by Admiral Bob, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Living Nightmare](https://ccmixter.org/files/snowflake/54422) by Madam Snowflake, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)

## electronic (8 tracks)

- [Sawmill](https://ccmixter.org/files/gurdonark/23358) by gurdonark, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Astral Travel](https://ccmixter.org/files/Astral/44282) by Astral, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Killer Smile](https://ccmixter.org/files/ramblinglibrarian/39789) by Ivan Chew, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Clean](https://ccmixter.org/files/donnieozone/39961) by Donnie Ozone, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Over Here](https://ccmixter.org/files/Psykick/40723) by Psykick, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [We Are More (Cold Ears Remix Event Pell)](https://ccmixter.org/files/jlbrock44/59515) by spinningmerkaba, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [These Mortal Lips](https://ccmixter.org/files/PorchCat/56796) by PorchCat, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [starfrosch - Deadfro5h (Jerry Spoon Remix)](https://ccmixter.org/files/Jerry_Spoon/60824) by Jerry_Spoon, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)

## hiphop (8 tracks)

- [I dunno](https://ccmixter.org/files/grapes/16626) by grapes, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Drops of H2O ( The Filtered Water Treatment )](https://ccmixter.org/files/djlang59/37792) by J.Lang, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Parametaphoriquement](https://ccmixter.org/files/gmz/19367) by gmz, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [beeKoo mix](https://ccmixter.org/files/lazztunes07/12238) by Lasswell, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [THIS IS OUR MUSIC (Thruewiddit mix)](https://ccmixter.org/files/duckett/15556) by duckett, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Please Don't Wish Me A Merry Christmas](https://ccmixter.org/files/mindmapthat/34678) by Kara Square, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Sola Solita](https://ccmixter.org/files/mykleanthony/20638) by mykleanthony, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [L.T.H. (AA's Refix)](https://ccmixter.org/files/Citizen_X0/30395) by Abstract Audio, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)

## lofi (8 tracks)

- [Space Bazooka](https://ccmixter.org/files/Kirkoid/43005) by Kirkoid, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [This is Independence Day](https://ccmixter.org/files/scomber/24633) by ScOmBer, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Music Through Love ft. Kara Square](https://ccmixter.org/files/Apoxode/62724) by Apoxode, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [0450am](https://ccmixter.org/files/airtone/65028) by airtone, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Once](https://ccmixter.org/files/khidir/17461) by khidir, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [REQUIEM FOR A LOVE](https://ccmixter.org/files/BOCrew/36439) by Bocrew, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Dirtbag](https://ccmixter.org/files/hansatom/66001) by Hans Atom, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [Piano Song For Goodnight](https://ccmixter.org/files/doxent/47797) by Doxent Zsigmond, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)

## orchestral (8 tracks)

- [Never Heard a Rhyme Like This Before](https://ccmixter.org/files/scottaltham/18619) by Scott Altham, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [Orc March](https://ccmixter.org/files/basematic/33579) by basematic, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [On Your Grave](https://ccmixter.org/files/wellman/21636) by wellman, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Ethereal Space](https://ccmixter.org/files/snowflake/33318) by Madam Snowflake, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Forgotten Land](https://ccmixter.org/files/doxent/45486) by Doxent Zsigmond, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Quiet Rain](https://ccmixter.org/files/onlymeith/33867) by onlymeith, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Scottish Hearts](https://ccmixter.org/files/admiralbob77/30581) by Admiral Bob, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Black Shadow](https://ccmixter.org/files/hansatom/42282) by Hans Atom, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)

## jazz (8 tracks)

- [24 Ton Elephant (ft The.Spirit.Of.Light)](https://ccmixter.org/files/Kaer_Trouz/20579) by Kaer Trouz, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Pushin' Daisies](https://ccmixter.org/files/VJ_Memes/31981) by Jeris, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Bedtime Blues](https://ccmixter.org/files/cuajitoben/29148) by Down With Ben, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Winter Walk (Silver Trumpet Mix)](https://ccmixter.org/files/jlbrock44/35050) by spinningmerkaba, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [bluenotes](https://ccmixter.org/files/airtone/64427) by airtone, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [It's a Blessing](https://ccmixter.org/files/unreal_dm/27669) by unreal_dm, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Bye Bye 2010](https://ccmixter.org/files/Pitx/29923) by Pitx, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Porque](https://ccmixter.org/files/romancito/29028) by Calling Sister Midnight, Attribution (http://creativecommons.org/licenses/by/2.5/)

## ambient (8 tracks)

- [Persephone](https://ccmixter.org/files/snowflake/22364) by Madam Snowflake, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [The Long Goodbye](https://ccmixter.org/files/flatwound/14476) by John Pazdan, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [The Right Voice](https://ccmixter.org/files/SackJo22/33699) by SackJo22, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [Photo theme: Window like](https://ccmixter.org/files/zeos/2905) by Antony Raijekov, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [The Broken](https://ccmixter.org/files/admiralbob77/33304) by Admiral Bob, Attribution (3.0) (http://creativecommons.org/licenses/by/3.0/)
- [sevenhundredbeats](https://ccmixter.org/files/duncan_beattie/7116) by duncan_beattie, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [Time to Take Out the Trash (bill berry mix)](https://ccmixter.org/files/williamberry/6855) by William Berry, Attribution (http://creativecommons.org/licenses/by/2.5/)
- [Ophelia's Song](https://ccmixter.org/files/grapes/24049) by grapes, Attribution (http://creativecommons.org/licenses/by/2.5/)

## game-chiptune (11 tracks)

- [Ein Sof](https://archive.org/details/m3d059-ein-sof-by-nullsleep) by [m3d059] Ein Sof by Nullsleep, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [Old Hat](https://archive.org/details/Uncertainty3) by Adhesion, CC BY 2.5 (http://creativecommons.org/licenses/by/2.5/)
- [Renoun](https://archive.org/details/Uncertainty3) by Adhesion, CC BY 2.5 (http://creativecommons.org/licenses/by/2.5/)
- [Bit](https://archive.org/details/bitsandbites) by dotCommunism, CC BY 2.5 (http://creativecommons.org/licenses/by/2.5/)
- [Bytes](https://archive.org/details/bitsandbites) by dotCommunism, CC BY 2.5 (http://creativecommons.org/licenses/by/2.5/)
- [Двач мёртв](https://archive.org/details/sputnikrecords004) by Schuldiner, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [Пруфов не будет](https://archive.org/details/sputnikrecords004) by Schuldiner, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [001 - P_25122009_2_1](https://archive.org/details/gt233Auxomaux-Anthology2002-2011) by 7a3xca, outremal, Auxomaux, AHTICTAP, Public domain (http://creativecommons.org/publicdomain/zero/1.0/)
- [002 - Track 01](https://archive.org/details/gt233Auxomaux-Anthology2002-2011) by Auxomaux, Public domain (http://creativecommons.org/publicdomain/zero/1.0/)
- [The Life You Left Behind](https://archive.org/details/ER37leftbehind) by Adhesion & Scrap Heap, Public domain (http://creativecommons.org/licenses/publicdomain/)
- [Wagon Ride](https://archive.org/details/ER37leftbehind) by Adhesion & Scrap Heap, Public domain (http://creativecommons.org/licenses/publicdomain/)

## metal (11 tracks)

- [Axhom Event Horizon Instrumental](https://archive.org/details/FreeMetalSongs) by David Fau Casquel, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [Axhom evolution Instrumental](https://archive.org/details/FreeMetalSongs) by David Fau Casquel, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [01 Haunted Soldier](https://archive.org/details/metvse2) by METVSE Project, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [02 Evil Inside](https://archive.org/details/metvse2) by METVSE Project, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [In a Painted Black World](https://archive.org/details/gt536Maelstrom-ThePassage) by Maelstrom, Public domain (http://creativecommons.org/publicdomain/zero/1.0/)
- [I Dreamt for a Brighter Sky](https://archive.org/details/gt536Maelstrom-ThePassage) by Maelstrom, Public domain (http://creativecommons.org/publicdomain/zero/1.0/)
- [Fall](https://archive.org/details/gt102Edgecrusher-Fall) by Edgecrusher, Public domain (http://creativecommons.org/publicdomain/zero/1.0/)
- [Real Monster](https://archive.org/details/gt102Edgecrusher-Fall) by Edgecrusher, Public domain (http://creativecommons.org/publicdomain/zero/1.0/)
- [From Hell](https://archive.org/details/OMR002) by Balthasar, CC BY 3.0 (http://creativecommons.org/licenses/by/3.0/)
- [The Ghost Pirates](https://archive.org/details/OMR005) by Balthasar, CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/)
- [Psychedelic Investigation](https://archive.org/details/a-794) by Illegal Ones, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
