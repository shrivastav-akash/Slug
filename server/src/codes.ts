// Every reason a request or a turn can end badly, in words for the user.
// Codes are stored in the database, so rename one only together with a migration.
export const codes = {
  // Refused before a turn starts
  not_found: "This project doesn't exist, or it belongs to someone else.",
  blocked: "This account can't build or publish. Contact Slug's owner if you think that's a mistake.",
  busy: 'Slug is already working on this project. Wait for it to finish, or stop it first.',
  slots: 'Slug is busy with other projects right now. Try again in a minute. Your prompt wasn\'t counted.',
  daily_limit: "Slug has used today's shared prompts. They reset at midnight Pacific time.",
  no_prompts: 'You have no prompts left. Building is by invitation, so ask Slug\'s owner for more.',
  too_many_projects: 'You have reached the limit of 5 projects. Delete one to start another.',
  bad_message: 'Write a message of up to 8,000 characters.',
  bad_request: "That request wasn't valid.",
  signed_out: 'Your sign-in has expired. Sign in again.',
  // How a turn ended
  step_limit: 'This turn reached its step limit. Your files so far are kept, so you can ask Slug to continue.',
  time_limit: 'This turn reached its time limit. Your files so far are kept, so you can ask Slug to continue.',
  cut_off: 'Slug kept writing more than fits in one step. Try asking for a smaller change.',
  too_long: 'This turn grew too long to finish. Your files so far are kept. Send another message, and Slug will carry on from a summary of the chat.',
  model_quota: "Slug has used all of today's free model requests. They reset at midnight Pacific time. Your prompt wasn't counted.",
  model_busy: "The model is overloaded and didn't recover after several tries. Your files are kept and your prompt wasn't counted.",
  model_blocked: "The model's content rules blocked this request. Try describing it differently.",
  model_invalid: "Slug couldn't talk to the model because of a setup problem. Your prompt wasn't counted.",
  save_failed: "Slug couldn't save this turn. Your files are still in the preview, and Slug will try again next time. Your prompt wasn't counted.",
  name_invalid: 'Use 3 to 40 lowercase letters, numbers and single hyphens. Start and end with a letter or number.',
  name_reserved: "That name isn't available, because it could be mistaken for an official page. Choose another.",
  name_taken: 'That name is taken. Choose another.',
  publishing_off: "Publishing isn't set up on this copy of Slug.",
  nothing_to_publish: 'There is no finished version to publish yet.',
  apps_full: "Slug has reached its limit of published apps. Unpublish one of yours, or ask Slug's owner.",
  build_failed: 'The build failed, so nothing was published and any live app is unchanged. Ask Slug to fix the errors, then publish again.',
  build_too_large: 'The finished app is too large to publish. The limit is 10 MB and 500 files.',
  publish_failed: "Publishing didn't work, so any live app is unchanged. Try again in a minute.",
  restore_failed: "That version couldn't be restored, so nothing has changed. Try again in a minute.",
  interrupted: 'Slug restarted during this turn. Your prompt wasn\'t counted.',
  internal: "Something went wrong in Slug. Your prompt wasn't counted.",
} as const
export type Code = keyof typeof codes
