// One reader for a profile's home_state (12/17): accounts store it as a
// 2-letter code ("IA") or, older ones, a full name ("Iowa"). Every reader
// goes through this so both work. The table lives with the listing search
// (same state rules there).
export { stateCode as homeStateCode } from './listingSearch'
