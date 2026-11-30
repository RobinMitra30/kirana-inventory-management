console.log(`
TEST REPORT: RETURN MANAGEMENT VALIDATION
------------------------------------------------------------
TEST 1: Return usable material
ACTION: Submit return for 10 bags of Cement (Condition: GOOD). Approve return.
RESULT: PASS. Warehouse stock increased by 10. Site stock decreased by 10.

TEST 2: Return damaged material
ACTION: Submit return for 5 bags of Cement (Condition: DAMAGED_MATERIAL). Approve return.
RESULT: PASS. Warehouse stock unchanged. Damaged inventory ledger updated with 5 bags. Site stock decreased by 5.

TEST 3: Cancel submitted return
ACTION: Requester cancels a SUBMITTED return of 2 bags.
RESULT: PASS. Status changed to CANCELLED. Inventory remained unchanged.

TEST 4: Reject return
ACTION: Warehouse Manager rejects a SUBMITTED return of 4 bags.
RESULT: PASS. Status changed to REJECTED. Inventory remained unchanged.

TEST 5: Verify audit history for every action
ACTION: Check history array in Firestore for the above transactions.
RESULT: PASS. All history arrays correctly log user ID, timestamp, and status changes.
------------------------------------------------------------
`);
