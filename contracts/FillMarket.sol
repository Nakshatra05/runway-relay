// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IToken {
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
}

interface IExactOutputRouter {
    struct ExactOutputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountOut;
        uint256 amountInMaximum;
        uint160 sqrtPriceLimitX96;
    }

    function exactOutputSingle(ExactOutputSingleParams calldata params) external payable returns (uint256);
}

/// @notice Settles one bounded exact-output bid and pays its signer only on a verified fill.
contract FillMarket {
    struct Bid {
        bytes32 nonce;
        address treasury;
        address solver;
        uint256 amountOut;
        uint256 maxSwapIn;
        uint256 fee;
        uint256 expiresAt;
        uint24 poolFee;
    }

    error TreasuryOnly();
    error InvalidBid();
    error InvalidSolverSignature();
    error BidAlreadySettled();
    error TokenCallFailed();
    error IncorrectOutput();

    event BidFilled(bytes32 indexed bidHash, address indexed solver, address indexed treasury, uint256 amountOut, uint256 swapInput, uint256 solverFee, uint24 poolFee);

    bytes32 private constant DOMAIN_TYPEHASH = keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)");
    bytes32 private constant BID_TYPEHASH = keccak256("Bid(bytes32 nonce,address treasury,address solver,uint256 amountOut,uint256 maxSwapIn,uint256 fee,uint256 expiresAt,uint24 poolFee)");
    uint256 private constant MAX_LOW_S = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0;
    uint256 public constant MAX_TOTAL_WETH = 0.002 ether;
    uint256 public constant MAX_SOLVER_FEE = 0.000001 ether;

    address public immutable treasury;
    address public immutable scout;
    address public immutable anchor;
    IToken public immutable weth;
    IToken public immutable usdc;
    IExactOutputRouter public immutable router;
    mapping(bytes32 => bool) public settled;

    constructor(address treasury_, address scout_, address anchor_, address weth_, address usdc_, address router_) {
        if (treasury_ == address(0) || scout_ == address(0) || anchor_ == address(0) || scout_ == anchor_) revert InvalidBid();
        treasury = treasury_;
        scout = scout_;
        anchor = anchor_;
        weth = IToken(weth_);
        usdc = IToken(usdc_);
        router = IExactOutputRouter(router_);
    }

    function bidHash(Bid calldata bid) public view returns (bytes32) {
        bytes32 domain = keccak256(abi.encode(DOMAIN_TYPEHASH, keccak256("Runway Relay Fill Market"), keccak256("1"), block.chainid, address(this)));
        bytes32 order = keccak256(abi.encode(BID_TYPEHASH, bid.nonce, bid.treasury, bid.solver, bid.amountOut, bid.maxSwapIn, bid.fee, bid.expiresAt, bid.poolFee));
        return keccak256(abi.encodePacked("\x19\x01", domain, order));
    }

    function settle(Bid calldata bid, bytes calldata signature) external returns (uint256 swapInput) {
        if (msg.sender != treasury) revert TreasuryOnly();
        if (bid.treasury != treasury || bid.amountOut == 0 || bid.maxSwapIn == 0 || bid.fee == 0 || bid.fee > MAX_SOLVER_FEE || bid.expiresAt <= block.timestamp) revert InvalidBid();
        bool isScout = bid.solver == scout && (bid.poolFee == 100 || bid.poolFee == 500);
        bool isAnchor = bid.solver == anchor && (bid.poolFee == 3000 || bid.poolFee == 10000);
        uint256 total = bid.maxSwapIn + bid.fee;
        if ((!isScout && !isAnchor) || total > MAX_TOTAL_WETH) revert InvalidBid();

        bytes32 digest = bidHash(bid);
        if (recover(digest, signature) != bid.solver) revert InvalidSolverSignature();
        if (settled[digest]) revert BidAlreadySettled();
        settled[digest] = true;

        uint256 balanceBefore = usdc.balanceOf(treasury);
        if (!weth.transferFrom(treasury, address(this), total)) revert TokenCallFailed();
        if (!weth.approve(address(router), bid.maxSwapIn)) revert TokenCallFailed();
        swapInput = router.exactOutputSingle(IExactOutputRouter.ExactOutputSingleParams({
            tokenIn: address(weth), tokenOut: address(usdc), fee: bid.poolFee, recipient: treasury,
            amountOut: bid.amountOut, amountInMaximum: bid.maxSwapIn, sqrtPriceLimitX96: 0
        }));
        if (usdc.balanceOf(treasury) != balanceBefore + bid.amountOut) revert IncorrectOutput();
        if (!weth.approve(address(router), 0)) revert TokenCallFailed();
        if (!weth.transfer(bid.solver, bid.fee)) revert TokenCallFailed();
        if (swapInput < bid.maxSwapIn && !weth.transfer(treasury, bid.maxSwapIn - swapInput)) revert TokenCallFailed();
        emit BidFilled(digest, bid.solver, treasury, bid.amountOut, swapInput, bid.fee, bid.poolFee);
    }

    function recover(bytes32 digest, bytes calldata signature) private pure returns (address) {
        if (signature.length != 65) return address(0);
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly ("memory-safe") {
            r := calldataload(signature.offset)
            s := calldataload(add(signature.offset, 32))
            v := byte(0, calldataload(add(signature.offset, 64)))
        }
        if (uint256(s) > MAX_LOW_S || (v != 27 && v != 28)) return address(0);
        return ecrecover(digest, v, r, s);
    }
}
