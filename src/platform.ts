// Portal integration seam. The CrazyGames build (`npm run build:crazygames`) hides
// self-hosted features (comments, external links); SDK calls get wired in here later.
export const IS_PORTAL = import.meta.env.MODE === 'crazygames';

export const platform = {
  gameplayStart() { /* CrazyGames: SDK.game.gameplayStart() */ },
  gameplayStop() { /* CrazyGames: SDK.game.gameplayStop() */ },
  happytime() { /* CrazyGames: SDK.game.happytime() */ },
  /** Natural ad break between rounds — resolves when it is safe to continue. */
  async midgameBreak(): Promise<void> { /* CrazyGames: SDK.ad.requestAd('midgame') */ },
};
