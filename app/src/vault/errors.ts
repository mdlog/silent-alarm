/**
 * The deploy is final on chain, but the vault could not be opened yet (the indexer lags
 * it). The address is known, so the app offers to open it instead of a second deploy.
 */
export class VaultNotOpenYet extends Error {
  constructor(
    readonly address: string,
    message: string,
    readonly txHash?: string,
    readonly block?: number,
  ) {
    super(message);
    this.name = 'VaultNotOpenYet';
  }
}
